// A document's versions through the client, the real boundary, the masker's server on mTLS and the worker, on the stages (the ingest
// by document): a version names its pages, as a list on each of them, received when its first page is admitted, and its first
// stage, once every page of the list has come, replaces the version before whole, a page left out in the middle among them; an
// empty page stores nothing; a version stopped partway is no version a reader sees until its resumption completes it; versions
// interleaved end as the core's order says; a page sent alone is a version of its own. Each time what the version a reader sees holds
// (core.passages), what a member reads of it under the read rule (storeReads.ts), and the namespaces its first stage retires.
// On the NER's double, one stage at a time: the clock moves a millisecond a send and the queue claims by its turn, so that the order of
// the stages is the test's. The world is testing/world.ts, the documents testing/documents.ts. Needs a server, as the suites of
// services/core/src/repositories/.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { DocumentStopped, PageRefused, ingestDocument, type DocumentIngest, type DocumentIngested, type DocumentRequest, type KeyHeld } from '../../packages/client/src/index.ts';
import { connectDatabase } from '../../packages/db/src/index.ts';
import { pageListOf } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { stageJobOf } from '../../services/core/src/ingest/contract.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { sweepIngestJobs } from '../../services/core/src/repositories/ingestJobs.ts';
import { PAGE_ROWS_MOST, readPassages } from '../../services/core/src/repositories/storeReads.ts';
import { INGEST_JOBS_RETENTION_MS } from '../../services/core/src/worker/ingestWorker.ts';
import { writeDocument } from './testing/documents.ts';
import { PROJECT, SPACE, SUBJECT, newMemoryId, sealedWorld, type SealedWorld } from './testing/world.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';

const WAITS = { timeout: 300_000 };

type Session = { readonly bearer: string; readonly key: KeyHeld };
type Version = { readonly id: string; readonly pages: string };

/** The client's transport to the world's listener, the clock a millisecond on at each send; `lost` makes a send's answer lost after the core had it. */
function transportOf(world: SealedWorld, fail: { at?: number; lost?: boolean } = {}) {
    let sends = 0;
    return async (request: DocumentRequest) => {
        world.h.clock.advance(1);
        sends += 1;
        if (sends === fail.at && fail.lost !== true) throw new Error('TEST: the connection dropped before the request was sent');
        const response = await fetch(`${world.server.url}${request.target}`, { method: request.method, headers: request.headers, body: request.body });
        const text = await response.text();
        if (sends === fail.at) throw new Error('TEST: the connection dropped before the answer was read');
        return { status: response.status, headers: response.headers, body: text === '' ? {} : JSON.parse(text) as unknown };
    };
}

/** A document's pages through the client. */
function send(world: SealedWorld, session: Session, sourceDoc: string, pages: DocumentIngest['pages'], options: Partial<DocumentIngest> & { fail?: { at?: number; lost?: boolean } } = {}) {
    const { fail, ...rest } = options;
    return ingestDocument({
        origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress, sourceDoc, pages,
        send: transportOf(world, fail), wait: async (ms) => { world.h.clock.advance(ms); }, now: world.h.clock.now, ...rest,
    });
}

/** A version of a document, as a sync would mint one: its id, and the list of these pages. */
const versionOf = (pages: readonly number[]): Version => ({ id: randomBytes(16).toString('hex'), pages: pageListOf(pages)! });

/** One page of a version, as the client seals it, with the version's list and id: for the interleavings, a page at a time. */
async function sendPage(world: SealedWorld, session: Session, sourceDoc: string, page: number, version: Version, content: string) {
    world.h.clock.advance(1);
    const sent = await world.ingest(session, content, { provenance: { sourceDoc, pageNumber: String(page), docType: 'pdf', pages: version.pages, version: version.id } });
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    return sent.memoryId;
}

/**
 * What the version a reader sees holds of a writer's document: each page its passages hold and the write it came in -- the write whose
 * namespace its passages name, reserved for it at its receipt (core.tier3_namespaces) --, by page.
 */
async function stored(world: SealedWorld, sourceDoc: string, owner = SUBJECT): Promise<Array<[number, string]>> {
    const rows = await world.h.scratch.sql<Array<{ page: number; memory_id: string }>>`SELECT DISTINCT p.page, n.memory_id FROM core.passages p
        JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id
        JOIN core.tier3_namespaces n ON n.project_id = p.project_id AND n.ns = p.tier3_ns
        WHERE d.source_doc = ${sourceDoc} AND d.owner_id = ${owner} ORDER BY p.page, n.memory_id`;
    return rows.map((row) => [row.page, row.memory_id]);
}

/**
 * What a member reads of the documents of an id, its own and those published to the Space, through the stores' reads under the read rule
 * (storeReads.ts, readPassages): each passage it reads, as its page and the write it came in, by page.
 */
async function read(world: SealedWorld, sourceDoc: string, subject = SUBJECT): Promise<Array<[number, string]>> {
    const sql = world.h.scratch.sql;
    const documentIds = (await sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE project_id = ${PROJECT} AND source_doc = ${sourceDoc}`)
        .map((row) => row.document_id);
    if (documentIds.length === 0) return [];
    const passages: Array<{ documentId: string; ordinal: number; page: number }> = [];
    for (let after: readonly [string, number] | undefined, n = 0; n < 100; n++) {
        const page = await readPassages(world.h.database.db, { reader: { kind: 'subject', subject }, scope: { projectId: PROJECT, clusterIds: [SPACE] }, documentIds,
            take: { rows: PAGE_ROWS_MOST, after } });
        passages.push(...page.rows);
        if (page.next === null) break;
        after = page.next;
    }
    const writes = await sql<Array<{ document_id: string; ordinal: number; memory_id: string }>>`SELECT p.document_id, p.ordinal, n.memory_id FROM core.passages p
        JOIN core.tier3_namespaces n ON n.project_id = p.project_id AND n.ns = p.tier3_ns WHERE p.project_id = ${PROJECT} AND p.document_id = ANY(${sql.array(documentIds)})`;
    const writeOf = new Map(writes.map((w) => [`${w.document_id} ${w.ordinal}`, w.memory_id]));
    const pairs = new Map(passages.map((p) => {
        const write = writeOf.get(`${p.documentId} ${p.ordinal}`)!;
        return [`${p.page} ${write}`, [p.page, write] as [number, string]];
    }));
    return [...pairs.values()].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
}

/** The families among these whose write's namespace is still reserved, and the pieces of dictionary under them: what no first stage retired. */
async function namespacesOf(world: SealedWorld, families: readonly string[]): Promise<{ readonly families: string[]; readonly pieces: number }> {
    const sql = world.h.scratch.sql;
    const alive = await sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.tier3_namespaces WHERE project_id = ${PROJECT} AND memory_id = ANY(${sql.array([...families])}) ORDER BY memory_id`;
    const [{ n }] = await sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND memory_id = ANY(${sql.array([...families])})`;
    return { families: alive.map((row) => row.memory_id), pieces: n };
}

/** What each of these writes' page jobs came to: its state, or its outcome's word -- `written n`, or why nothing -- by family. */
async function pagesSaid(world: SealedWorld, families: readonly string[]): Promise<Record<string, string>> {
    const sql = world.h.scratch.sql;
    const jobs = await sql<Array<{ memory_id: string; state: string; outcome: { written?: number; unchanged?: string } | null }>>`
        SELECT memory_id, state, outcome FROM core.ingest_jobs WHERE project_id = ${PROJECT} AND kind = 'page' AND memory_id = ANY(${sql.array([...families])})`;
    return Object.fromEntries(jobs.map((job) => [job.memory_id, job.state !== 'succeeded' ? job.state : job.outcome?.unchanged ?? `written ${job.outcome?.written}`]));
}

const familiesOf = (sent: DocumentIngested, pages?: readonly number[]) => sent.pages.filter((p) => pages === undefined || pages.includes(p.number)).map((p) => p.memoryId);
const sorted = (ids: readonly string[]) => [...ids].sort();
const byPage = (sent: DocumentIngested, pages?: readonly number[]): Array<[number, string]> => sent.pages.filter((p) => pages === undefined || pages.includes(p.number)).map((p) => [p.number, p.memoryId]);
const revised = (pages: readonly string[], version: number) => pages.map((page) => `${page}\nRevised in version ${version} of the document.`);
/** The pages of a version that leaves page two out: 1, 3, 4, ... up to `last`, each its number and its text of the document's. */
const withoutTwo = (pages: readonly string[], last: number, version: number) => [1, ...Array.from({ length: last - 2 }, (_, i) => i + 3)]
    .map((number) => ({ number, content: `${pages[number - 1]}\nRevised in version ${version} of the document.` }));

/** A world whose double reads the document's persons, and a worker that runs one stage at a time. */
async function worldOf(t: TestContext, persons: ReadonlyArray<{ readonly name: string }>) {
    const world = await sealedWorld(t, { double: { names: persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const worker = await world.worker(t, { concurrency: 1 });
    /** Every stage due ended, each succeeded. */
    const settled = async () => {
        const endings = await worker.settled();
        assert.ok(endings.every((e) => e.state === 'succeeded'), JSON.stringify(endings));
        return endings;
    };
    return { world, session, worker, settled };
}

test('a document of ten pages sent again whole as eight, then as ten: none of the earlier pages outside the new list, in the version a reader sees, in what a member reads, and in the namespaces; ten again, ten', WAITS, async (t) => {
    const document = writeDocument('report', 10);
    const { world, session, settled } = await worldOf(t, document.persons);
    const first = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    assert.equal(first.version?.pages, '1-10', 'the client lists the pages it was given');
    await settled();
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(first));
    // The positive control: a member reads every page of the first version, nine and ten among them.
    assert.deepEqual(await read(world, document.sourceDoc), byPage(first));
    assert.deepEqual((await namespacesOf(world, familiesOf(first))).families, sorted(familiesOf(first)));
    // What no version of this document may touch: the writer's other document, of twelve pages, and a write that names no page.
    const elsewhere = writeDocument('report', 12, 7);
    const other = await send(world, session, elsewhere.sourceDoc, elsewhere.pages, { whole: true });
    const plain = await world.ingest(session, 'TEST: a note that names no page.');
    await settled();

    const eight = await send(world, session, document.sourceDoc, revised(document.pages.slice(0, 8), 2), { whole: true });
    await settled();
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(eight), 'the eight pages of the second version, nothing of the first');
    assert.deepEqual(await stored(world, elsewhere.sourceDoc), byPage(other), 'the other document whole, its pages past eight among them');
    assert.deepEqual(await stored(world, `mem_${plain.memoryId}`), [[1, plain.memoryId]], 'the write that names no page');
    assert.deepEqual(await read(world, document.sourceDoc), byPage(eight), 'a member reads the eight, and neither page nine nor ten');
    assert.deepEqual(await read(world, elsewhere.sourceDoc), byPage(other));
    assert.deepEqual(await namespacesOf(world, familiesOf(first)), { families: [], pieces: 0 }, 'every namespace of the first version retired: eight replaced, two outside the list');
    assert.deepEqual((await namespacesOf(world, familiesOf(eight))).families, sorted(familiesOf(eight)));

    const ten = await send(world, session, document.sourceDoc, revised(document.pages, 3), { whole: true });
    await settled();
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(ten), 'ten pages again, all of the third version');
    assert.deepEqual(await read(world, document.sourceDoc), byPage(ten));
    assert.deepEqual(await namespacesOf(world, familiesOf(eight)), { families: [], pieces: 0 });
});

/**
 * Documents of 10, 30 and 100 pages, on the double, stored whole, then sent again whole with page two left out -- [1,3,...,8],
 * [1,3,...,20], [1,3,...,60] --, the client listing the pages it is given: page two must not outlive the version, searchable with its
 * namespace alive.
 */
for (const [kind, pages, last] of [['report', 10, 8], ['contract', 30, 20], ['statement', 100, 60]] as const) {
    test(`a document of ${pages} pages sent again whole as [1,3,...,${last}]: page two, left out in the middle, retired with every page past ${last}, in the version a reader sees, in what a member reads and in the namespaces`, WAITS, async (t) => {
        const document = writeDocument(kind, pages);
        const { world, session, settled } = await worldOf(t, document.persons);
        const first = await send(world, session, document.sourceDoc, document.pages, { whole: true });
        await settled();
        // The positive control: page two and every page of the first version read, their namespaces alive.
        assert.deepEqual(await read(world, document.sourceDoc), byPage(first));
        assert.ok((await read(world, document.sourceDoc)).some(([page]) => page === 2), 'page two read before');
        const second = await send(world, session, document.sourceDoc, withoutTwo(document.pages, last, 2), { whole: true });
        assert.equal(second.version?.pages, `1,3-${last}`, 'the gap explicit in the list');
        await settled();
        assert.deepEqual(await stored(world, document.sourceDoc), byPage(second), `the ${last - 1} pages of the second version, no page two`);
        assert.deepEqual(await read(world, document.sourceDoc), byPage(second), 'a member reads no page two, nor any page past the last');
        assert.deepEqual(await namespacesOf(world, familiesOf(first)), { families: [], pieces: 0 }, 'page two\'s namespace retired with the rest of the first version\'s');
    });
}

// @lesson -- red with the first stage keeping the namespaces of the writes it ends that no passage of its version names
// (services/core/src/ingest/document/stageOne.ts): an empty page's write, its page taken with no passage, keeps its namespace reserved and
// its dictionary, which no row names or will name.
test('a document of thirty pages sent again whole as twenty, two of them empty and page two left out: no passage of the earlier version outside the list, nor of the pages the new one has empty, which store nothing, the NER reading none of them; each page\'s job its passages\' count, an empty page\'s none, and its namespace retired', WAITS, async (t) => {
    const document = writeDocument('contract', 30);
    const { world, session, settled } = await worldOf(t, document.persons);
    const first = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await settled();
    assert.equal((await read(world, document.sourceDoc)).length, 30, 'the positive control: thirty pages read');
    const masked = world.calls.mask;
    const named = world.ner.calls.length;
    // The new version: twenty pages but page two, page five empty, page twelve white space alone, and page three beside the gap empty too.
    const pages = withoutTwo(document.pages, 20, 2).map((page) => (page.number === 5 || page.number === 3 ? { ...page, content: '' } : page.number === 12 ? { ...page, content: ' \n\f\t ' } : page));
    const second = await send(world, session, document.sourceDoc, pages, { whole: true });
    assert.equal(second.version?.pages, '1,3-20', 'the empty pages are pages of the version, sent empty');
    await settled();
    const empty = [3, 5, 12];
    const written = byPage(second).filter(([page]) => !empty.includes(page));
    assert.deepEqual(await stored(world, document.sourceDoc), written, 'sixteen pages of the second version; nothing of pages two, three, five or twelve, nor past twenty');
    assert.deepEqual(await read(world, document.sourceDoc), written);
    assert.equal(world.calls.mask - masked, 19, 'every page sent, the empty ones among them');
    // The pages the NER read, by their text: a version's later stages ask it of the texts they generate (derived.mask) besides.
    assert.equal(world.ner.calls.slice(named).filter((call) => call.texts.some((text) => text.includes('Revised in version 2 of the document.'))).length, 16, 'the model reads no empty page');
    // Each page's job, ended by the version's first stage: the passages its page holds, none for an empty page.
    const sql = world.h.scratch.sql;
    const counts = new Map((await sql<Array<{ memory_id: string; n: number }>>`SELECT n.memory_id, count(*)::int AS n FROM core.passages p
        JOIN core.tier3_namespaces n ON n.project_id = p.project_id AND n.ns = p.tier3_ns WHERE p.project_id = ${PROJECT} GROUP BY 1`).map((r) => [r.memory_id, r.n]));
    assert.deepEqual(await pagesSaid(world, familiesOf(second)), Object.fromEntries(second.pages.map((p) => [p.memoryId, `written ${empty.includes(p.number) ? 0 : counts.get(p.memoryId)}`])),
        'each empty page\'s job a success that wrote nothing');
    assert.ok(second.pages.every((p) => empty.includes(p.number) || (counts.get(p.memoryId) ?? 0) >= 1));
    assert.deepEqual(await namespacesOf(world, familiesOf(first)), { families: [], pieces: 0 }, 'the first version\'s thirty namespaces retired');
    assert.deepEqual((await namespacesOf(world, familiesOf(second))).families, sorted(written.map(([, family]) => family)), 'the empty pages\' own namespaces retired too: no row names them');
});

test('another writer\'s page of a document of the same id stays outside the new list: a document is its writer\'s, and a version replaces its own writer\'s document whole and no other\'s; each member reads its own and not the other\'s', WAITS, async (t) => {
    const document = writeDocument('report', 10);
    const { world, session, settled } = await worldOf(t, document.persons);
    await rows(world.h).member(PROJECT, SPACE, 'other');
    const other = await world.signIn('other');
    const first = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await settled();
    const theirs = await send(world, other, document.sourceDoc, [{ content: 'TEST: another member\'s copy of page nine.', number: 9 }]);
    await settled();
    // The new version leaves pages two, nine and ten out.
    const second = await send(world, session, document.sourceDoc, [1, 3, 4, 5, 6, 7].map((number) => ({ number, content: revised([document.pages[number - 1]!], 2)[0]! })), { whole: true });
    await settled();
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(second), 'the six new pages of the writer\'s document, and nothing of its earlier version');
    assert.deepEqual(await stored(world, document.sourceDoc, 'other'), byPage(theirs), 'the other member\'s document, of the same id, as it was');
    assert.deepEqual(await read(world, document.sourceDoc), byPage(second), 'the member reads its own; never the other member\'s private one');
    assert.deepEqual(await read(world, document.sourceDoc, 'other'), byPage(theirs), 'the other member reads its page alone');
    assert.deepEqual(await namespacesOf(world, familiesOf(first)), { families: [], pieces: 0 });
    assert.deepEqual((await namespacesOf(world, familiesOf(theirs))).families, familiesOf(theirs), 'the other writer\'s namespace lives on with its page');
});

test('a whole version stopped partway, its answer lost after the core had the page: the version incomplete, no stage of it runs and its pages are held, the earlier version whole, outside the new list included; the resumption, the stop\'s version given back, completes it, and its first stage replaces the earlier version whole', WAITS, async (t) => {
    const document = writeDocument('report', 10);
    const { world, session, settled } = await worldOf(t, document.persons);
    const first = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await settled();
    const pages = revised(document.pages.slice(0, 8), 2);
    // The fourth send reaches the core, which holds the page, and its answer is lost: the document stops there.
    const stopped = await send(world, session, document.sourceDoc, pages, { whole: true, fail: { at: 4, lost: true } }).then(() => null, (error: unknown) => error);
    assert.ok(stopped instanceof DocumentStopped, String(stopped));
    assert.deepEqual([stopped.page, stopped.ingested.map((p) => p.number), stopped.version?.pages], [4, [1, 2, 3], '1-8']);
    await settled();
    // Until its pages all come, the version is none a reader sees: the earlier one whole, its pages nine and ten among them.
    const admitted = [...stopped.ingested.map((p) => p.memoryId), stopped.memoryId];
    assert.deepEqual(Object.values(await pagesSaid(world, admitted)), ['held', 'held', 'held', 'held'], 'its four pages held for its stages');
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(first));
    assert.deepEqual(await read(world, document.sourceDoc), byPage(first));
    assert.deepEqual((await namespacesOf(world, familiesOf(first))).families, sorted(familiesOf(first)));
    // The resumption: the page the error named, its memory id and key, then the rest, whole again, the stop's version given back.
    const resumed = await send(world, session, document.sourceDoc, [{ content: pages[3] as string, number: 4, memoryId: stopped.memoryId, idempotencyKey: stopped.idempotencyKey }, ...pages.slice(4)],
        { whole: true, version: stopped.version! });
    assert.deepEqual(resumed.pages.map((p) => [p.number, p.repeated]), [[4, true], [5, false], [6, false], [7, false], [8, false]], 'page four answered with its first job');
    assert.deepEqual(resumed.version, stopped.version, 'the same version: its id and its list');
    await settled();
    const whole: Array<[number, string]> = [...stopped.ingested.map((p): [number, string] => [p.number, p.memoryId]), [4, stopped.memoryId], ...byPage(resumed, [5, 6, 7, 8])];
    assert.deepEqual(await stored(world, document.sourceDoc), whole, 'the whole second version');
    assert.deepEqual(await read(world, document.sourceDoc), whole);
    assert.deepEqual(await namespacesOf(world, familiesOf(first)), { families: [], pieces: 0 });
});

test('pages sent alone that close a version, stopped at a page whose answer was lost after the core had it: the stop names the `closes` the call gave, and the call resumed with it is answered with the job of the first time; without it, the key\'s request is another, 422 idempotency_key_reused', WAITS, async (t) => {
    const { world, session } = await worldOf(t, []);
    const sourceDoc = 'pdf_00000000000000bd';
    const V = versionOf([1, 2, 3]);
    await sendPage(world, session, sourceDoc, 1, V, 'TEST: version V, page one.');
    const refused = await send(world, session, sourceDoc, [{ number: 2, content: 'TEST: page two alone.' }]).then(() => null, (error: unknown) => error);
    assert.ok(refused instanceof PageRefused && refused.openVersion === V.id && refused.closes === null, String(refused));
    // Sent again from it with closes V, page three after it, whose answer is lost once the core has it.
    const stopped = await send(world, session, sourceDoc, [{ number: 2, content: 'TEST: page two alone.', memoryId: refused.memoryId, idempotencyKey: refused.idempotencyKey },
        { number: 3, content: 'TEST: page three alone.' }], { closes: V.id, fail: { at: 2, lost: true } }).then(() => null, (error: unknown) => error);
    assert.ok(stopped instanceof DocumentStopped && !(stopped instanceof PageRefused), String(stopped));
    assert.deepEqual([stopped.page, stopped.ingested.map((p) => p.number), stopped.closes], [3, [2], V.id]);
    const three = { number: 3, content: 'TEST: page three alone.', memoryId: stopped.memoryId, idempotencyKey: stopped.idempotencyKey };
    const without = await send(world, session, sourceDoc, [three]).then(() => null, (error: unknown) => error);
    assert.ok(without instanceof PageRefused, String(without));
    assert.deepEqual([without.status, without.code], [422, 'idempotency_key_reused'], 'the page\'s payload held closes');
    const resumed = await send(world, session, sourceDoc, [three], { closes: stopped.closes! });
    assert.deepEqual(resumed.pages.map((p) => [p.number, p.memoryId, p.repeated]), [[3, stopped.memoryId, true]], 'page three answered with its first job');
});

test('@lesson a whole version stopped at its first page, the core never having had it: the earlier version stays whole, outside the new list included, until the resumption completes the version and its first stage commits; resumed from page one, its number and version given, the version is whole', WAITS, async (t) => {
    // The moment of the retirement is the new version's first commit, its first stage's.
    const document = writeDocument('report', 10);
    const { world, session, settled } = await worldOf(t, document.persons);
    const first = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await settled();
    const pages = revised(document.pages.slice(0, 8), 2);
    const stopped = await send(world, session, document.sourceDoc, pages, { whole: true, fail: { at: 1 } }).then(() => null, (error: unknown) => error);
    assert.ok(stopped instanceof DocumentStopped, String(stopped));
    assert.deepEqual([stopped.page, stopped.ingested.length], [1, 0]);
    await settled();
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(first), 'the earlier version whole: nothing of the new one written');
    assert.deepEqual(await read(world, document.sourceDoc), byPage(first), 'pages nine and ten still read');
    const resumed = await send(world, session, document.sourceDoc, [{ content: pages[0] as string, number: stopped.page, memoryId: stopped.memoryId, idempotencyKey: stopped.idempotencyKey }, ...pages.slice(1)],
        { whole: true, version: stopped.version! });
    await settled();
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(resumed));
    assert.deepEqual(await namespacesOf(world, familiesOf(first)), { families: [], pieces: 0 });
});

/**
 * Two versions of one document interleaved, as two syncs of one connector: A of ten pages and B of eight, a page of each in turn, every
 * page admitted before a stage runs. The order is the core's, each version received at its first page: the newer's receipt closes the
 * older (maskedIngest.ts, `open`, `complete`), and its first stage takes the newest write of each page and ends the older's, older.
 */
async function interleaved(t: TestContext, aFirst: boolean) {
    const document = writeDocument('report', 12, aFirst ? 1 : 2);
    const world = await sealedWorld(t, { double: { names: document.persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const writer = await world.worker(t, { concurrency: 1 });
    const earlier = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await writer.settled();
    await writer.close();
    const A = versionOf(Array.from({ length: 10 }, (_, i) => i + 1));
    const B = versionOf(Array.from({ length: 8 }, (_, i) => i + 1));
    const a: Array<[number, string]> = [];
    const b: Array<[number, string]> = [];
    for (let page = 1; page <= 8; page++) {
        const sendA = async () => { a.push([page, await sendPage(world, session, document.sourceDoc, page, A, `TEST: version A, page ${page}.`)]); };
        const sendB = async () => { b.push([page, await sendPage(world, session, document.sourceDoc, page, B, `TEST: version B, page ${page}.`)]); };
        if (aFirst) { await sendA(); await sendB(); } else { await sendB(); await sendA(); }
    }
    for (const page of [9, 10]) a.push([page, await sendPage(world, session, document.sourceDoc, page, A, `TEST: version A, page ${page}.`)]);
    const receipts = await world.h.scratch.sql<Array<{ version: number; complete: boolean }>>`SELECT r.version, r.complete FROM core.document_receipts r
        JOIN core.documents d ON d.project_id = r.project_id AND d.document_id = r.document_id WHERE d.source_doc = ${document.sourceDoc} ORDER BY r.version`;
    const worker = await world.worker(t, { concurrency: 1 });
    const endings = await worker.settled();
    assert.ok(endings.every((e) => e.state === 'succeeded'), JSON.stringify(endings));
    return { world, session, document, earlier, a, b, receipts, worker };
}

test('two versions interleaved, a page of A then the same page of B: A is received first, B\'s first page ends it, and B, the newest, is whole once its eight pages came; A never complete, no stage of it runs, its first page ended older by B\'s first stage and every later one as it came, its nine and ten outside B\'s list among them; nothing of the earlier twelve', WAITS, async (t) => {
    const { world, document, earlier, a, b, receipts } = await interleaved(t, true);
    assert.deepEqual(receipts.map((r) => [r.version, r.complete]), [[1, true], [2, false], [3, true]], 'the earlier version, A closed by B before its pages all came, B');
    assert.deepEqual(await stored(world, document.sourceDoc), b, 'B whole, where a page\'s last writer kept A\'s nine and ten before');
    assert.deepEqual(await read(world, document.sourceDoc), b);
    assert.deepEqual(await namespacesOf(world, [...familiesOf(earlier), ...a.map(([, family]) => family)]), { families: [], pieces: 0 }, 'the earlier version\'s and A\'s');
    assert.deepEqual(Object.values(await pagesSaid(world, a.map(([, family]) => family))), Array.from({ length: 10 }, () => 'older_version'), 'each page of A, saying why');
    assert.deepEqual(Object.values(await pagesSaid(world, b.map(([, family]) => family))), Array.from({ length: 8 }, () => 'written 1'));
});

test('two versions interleaved, a page of B then the same page of A: B is received first and A, the newest, is whole; nothing of B, nor of the earlier twelve past ten; and a third version, sent whole after, is whole', WAITS, async (t) => {
    const { world, session, document, earlier, a, b, worker } = await interleaved(t, false);
    assert.deepEqual(await stored(world, document.sourceDoc), a);
    assert.deepEqual(await read(world, document.sourceDoc), a);
    assert.deepEqual(await namespacesOf(world, [...familiesOf(earlier), ...b.map(([, family]) => family)]), { families: [], pieces: 0 });
    // A third version, five pages, after both: whole, nothing of A.
    const third = await send(world, session, document.sourceDoc, revised(document.pages.slice(0, 5), 3), { whole: true });
    assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'));
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(third));
    assert.deepEqual(await read(world, document.sourceDoc), byPage(third));
    assert.deepEqual(await namespacesOf(world, a.map(([, family]) => family)), { families: [], pieces: 0 });
});

test('a newer version stopped partway, an older one\'s page coming late, admitted after the newer\'s first: the older version whole, its late page the newest write of its page, and nothing of the newer while it is not complete; then the resumption, and the newer is whole, nothing of the older', WAITS, async (t) => {
    const document = writeDocument('report', 10, 3);
    const world = await sealedWorld(t, { double: { names: document.persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const sql = world.h.scratch.sql;
    const earlier = await (async () => {
        const first = await world.worker(t, { concurrency: 1 });
        const sent = await send(world, session, document.sourceDoc, document.pages, { whole: true });
        await first.settled();
        await first.close();
        return sent;
    })();
    // No worker now: every page below is admitted before any stage runs. The older version A, ten pages, admitted first.
    const A = versionOf(Array.from({ length: 10 }, (_, i) => i + 1));
    const a: Array<[number, string]> = [];
    for (let page = 1; page <= 10; page++) a.push([page, await sendPage(world, session, document.sourceDoc, page, A, `TEST: version A, page ${page}.`)]);
    // The newer version B, eight pages, stopped at its fourth, the core never having had it: B's first page admitted after A's ten.
    const pages = revised(document.pages.slice(0, 8), 2);
    const stopped = await send(world, session, document.sourceDoc, pages, { whole: true, fail: { at: 4 } }).then(() => null, (error: unknown) => error);
    assert.ok(stopped instanceof DocumentStopped, String(stopped));
    // A page of A admitted after B's first: its sync sending late.
    const late = await sendPage(world, session, document.sourceDoc, 7, A, 'TEST: version A, page seven, sent late.');
    const versions = await sql<Array<{ memory_id: string; document_version: number }>>`SELECT memory_id, document_version FROM core.ingest_jobs WHERE project_id = ${PROJECT} AND kind = 'page' AND state = 'held'`;
    const versionOfPage = new Map(versions.map((row) => [row.memory_id, row.document_version]));
    assert.deepEqual([a.map(([, family]) => versionOfPage.get(family)), stopped.ingested.map((p) => versionOfPage.get(p.memoryId)), versionOfPage.get(late)], [Array.from({ length: 10 }, () => 2), [3, 3, 3], 2],
        'the earlier version 1; A 2, received at its first page; B 3; A\'s page after B\'s first, A\'s own version, fixed when A was first received');
    // A complete, its ten pages in before B's first: its first stage queued, and its late page held for it. B is not complete: no stage of it.
    const worker = await world.worker(t, { concurrency: 1 });
    assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const mid: Array<[number, string]> = [...a.slice(0, 6), [7, late], ...a.slice(7)];
    assert.deepEqual(await stored(world, document.sourceDoc), mid, 'A whole, its late page seven the newest write of it; nothing of B, whose version is not complete');
    // The resumption, the stop's version given back: B whole.
    const resumed = await send(world, session, document.sourceDoc, [{ content: pages[3] as string, number: 4, memoryId: stopped.memoryId, idempotencyKey: stopped.idempotencyKey }, ...pages.slice(4)],
        { whole: true, version: stopped.version! });
    assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const whole: Array<[number, string]> = [...stopped.ingested.map((p): [number, string] => [p.number, p.memoryId]), ...byPage(resumed)];
    assert.deepEqual(await stored(world, document.sourceDoc), whole, 'B whole');
    assert.deepEqual(await read(world, document.sourceDoc), whole);
    assert.deepEqual(await namespacesOf(world, [...familiesOf(earlier), ...a.map(([, family]) => family), late]), { families: [], pieces: 0 });
});

// @lesson -- red with a first stage keeping the namespaces of the pages it ends older (stageOne.ts): pages sent alone before a newer version,
// ended older by its first stage, keep their writes' namespaces reserved and their dictionaries, which no row names or will name.
test('pages sent alone before a version, each a version of its own whose first stage runs after the newer\'s commit -- a retry\'s later turn --, write nothing over it: the newer version\'s first stage ends their pages older, page nine, outside its list, among them, and their own first stages, later, move nothing; a page sent after it writes', WAITS, async (t) => {
    const document = writeDocument('report', 10, 20);
    const world = await sealedWorld(t, { double: { names: document.persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const sql = world.h.scratch.sql;
    const first = await world.worker(t, { concurrency: 1 });
    await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await first.settled();
    await first.close();
    // No worker now. Three corrections sent alone, each its own page -- nine, three, and four emptied --, each a version of its own, their
    // first stages given a turn an hour on.
    const alone = await send(world, session, document.sourceDoc, [
        { number: 3, content: 'TEST: page three corrected, sent alone.' }, { number: 4, content: '' }, { number: 9, content: 'TEST: page nine corrected, sent alone.' },
    ]);
    const held = familiesOf(alone);
    const stagesOf = async () => (await sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs
        WHERE project_id = ${PROJECT} AND kind = 'page' AND memory_id = ANY(${sql.array(held)})`).map((row) => stageJobOf(row.document_id, row.document_version, 1).jobId);
    const later = await stagesOf();
    await sql`UPDATE core.ingest_jobs SET available_at = ${new Date(world.h.clock.now() + 3_600_000)} WHERE job_id = ANY(${sql.array(later)})`;
    // The document synced again whole, eight pages: page nine removed, pages three and four the version's.
    const v2 = await send(world, session, document.sourceDoc, revised(document.pages.slice(0, 8), 2), { whole: true });
    const worker = await world.worker(t, { concurrency: 1 });
    assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(v2), 'the positive control: the version whole before the corrections\' stages run');
    assert.deepEqual(Object.values(await pagesSaid(world, held)), ['older_version', 'older_version', 'older_version'], 'each correction\'s page, an older write the version\'s first stage ended');
    // Their turn, on the world's clock: the queue woken, as an enqueue wakes it.
    const ended = worker.endings.length;
    await sql`UPDATE core.ingest_jobs SET available_at = ${new Date(world.h.clock.now())} WHERE job_id = ANY(${sql.array(later)})`;
    await sql`SELECT pg_catalog.pg_notify('core_ingest_jobs', '')`;
    await worker.settled();
    const said = worker.endings.slice(ended).map((e) => [e.jobId, e.state, (e as { outcome?: { unchanged?: string } }).outcome?.unchanged]);
    assert.deepEqual(said.sort(), later.map((jobId) => [jobId, 'succeeded', 'older_version']).sort(), 'each the older version, saying so');
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(v2), 'the version, newer than the pages sent alone, whole');
    assert.deepEqual(await read(world, document.sourceDoc), byPage(v2));
    assert.deepEqual(await namespacesOf(world, held), { families: [], pieces: 0 });
    // The permission: page nine sent alone after the version writes.
    const after = await send(world, session, document.sourceDoc, [{ number: 9, content: 'TEST: page nine, sent after the version.' }]);
    assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'));
    assert.deepEqual(await stored(world, document.sourceDoc), [...byPage(v2), ...byPage(after)]);
});

/**
 * The order of admission, on the stages: of two writes of one page the newer version's wins, whichever first stage the worker runs
 * first, and a page sent alone while a version is open is refused. Each case admits its writes first, then runs their first stages one
 * at a time, in both orders, on a document of its own of four pages.
 */
type Case = { readonly world: SealedWorld; readonly session: Session; readonly sourceDoc: string; readonly earlier: DocumentIngested };

/**
 * The first stages of the versions these writes were received into, each run once in the order the writes are given -- a version's
 * pages one stage, at its first write's place --, then every stage after them, by a worker of the case's own: what each write's page
 * came to, by family.
 */
async function inOrder(t: TestContext, world: SealedWorld, families: readonly string[]): Promise<Record<string, string>> {
    const sql = world.h.scratch.sql;
    const jobs = await sql<Array<{ memory_id: string; document_id: string; document_version: number }>>`SELECT memory_id, document_id, document_version
        FROM core.ingest_jobs WHERE project_id = ${PROJECT} AND kind = 'page' AND memory_id = ANY(${sql.array([...families])})`;
    const stageOf = new Map(jobs.map((job) => [job.memory_id, stageJobOf(job.document_id, job.document_version, 1).jobId]));
    const order = [...new Set(families.map((family) => stageOf.get(family)!))];
    const due = world.h.clock.now() - order.length;
    for (const [i, jobId] of order.entries()) await sql`UPDATE core.ingest_jobs SET available_at = ${new Date(due + i)} WHERE job_id = ${jobId} AND state = 'queued'`;
    const worker = await world.worker(t, { concurrency: 1 });
    const endings = await worker.settled();
    await worker.close();
    assert.ok(endings.every((e) => e.state === 'succeeded'), JSON.stringify(endings));
    return pagesSaid(world, families);
}

/** A page sent alone through the boundary: its family, its page held, a version of its own. */
async function sendAlone(world: SealedWorld, session: Session, sourceDoc: string, page: number, content: string): Promise<string> {
    world.h.clock.advance(1);
    const sent = await world.ingest(session, content, { provenance: { sourceDoc, pageNumber: String(page), docType: 'pdf' } });
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    return sent.memoryId;
}

/** A case: a document of its own, of four pages, written whole by a worker that then stops, so that what follows is admitted first. */
async function caseOf(t: TestContext, world: SealedWorld, session: Session, run: number): Promise<Case> {
    const document = writeDocument('report', 4, 40 + run);
    const writer = await world.worker(t, { concurrency: 1 });
    const earlier = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await writer.settled();
    await writer.close();
    return { world, session, sourceDoc: document.sourceDoc, earlier };
}

/** What the case's document is: the version a reader sees, what a member reads of it, and which of these families' namespaces stay reserved. */
async function holds(c: Case, families: readonly string[]) {
    return { stored: await stored(c.world, c.sourceDoc), read: await read(c.world, c.sourceDoc), alive: (await namespacesOf(c.world, families)).families };
}

test('the order of admission, through the client and the boundary: a page sent alone before a version, one after the version closed by its pages, and one that closes it, each in both orders of the first stages, ends in one store -- the version a reader sees, what a member reads and which namespaces live --; one sent while the version is open is refused, 409 version_open, the client stopping at it with the open version, nothing of it anywhere', WAITS, async (t) => {
    const persons = Array.from({ length: 6 }, (_, run) => writeDocument('report', 4, 40 + run).persons).flat();
    const world = await sealedWorld(t, { double: { names: persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    let run = 0;
    const bPage = (c: Case, version: Version, page: number) => sendPage(world, session, c.sourceDoc, page, version, `TEST: version B, page ${page}.`);
    /** One case in one order: what the store holds after, and what each page came to. */
    const once = async (where: 'before' | 'after' | 'closing', aloneFirst: boolean) => {
        const c = await caseOf(t, world, session, run++);
        const version = versionOf([1, 2, 3]);
        const fam: Record<string, string> = {};
        if (where === 'before') fam.alone = await sendAlone(world, session, c.sourceDoc, 2, 'TEST: page 2 sent alone.');
        fam.b1 = await bPage(c, version, 1);
        if (where === 'closing') {
            // B open: the page sent alone stops the document at it, the open version named, nothing of it written; sent again from it with
            // that version in `closes`, its number, memory id and key, it closes B and is admitted, a version of its own.
            const page = { number: 2, content: 'TEST: page 2 sent alone.' };
            const refused = await send(world, session, c.sourceDoc, [page]).then(() => null, (error: unknown) => error);
            assert.ok(refused instanceof PageRefused, String(refused));
            assert.deepEqual([refused.status, refused.code, refused.openVersion, refused.page], [409, 'version_open', version.id, 2]);
            assert.deepEqual([(await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs WHERE memory_id = ${refused.memoryId}`).length, (await namespacesOf(world, [refused.memoryId])).families], [0, []]);
            const sent = await send(world, session, c.sourceDoc, [{ ...page, memoryId: refused.memoryId, idempotencyKey: refused.idempotencyKey }], { closes: refused.openVersion! });
            fam.alone = sent.pages[0]!.memoryId;
        }
        fam.b2 = await bPage(c, version, 2);
        fam.b3 = await bPage(c, version, 3);
        if (where === 'after') fam.alone = await sendAlone(world, session, c.sourceDoc, 2, 'TEST: page 2 sent alone.');
        const order = aloneFirst ? ['alone', 'b1', 'b2', 'b3'] : ['b1', 'b2', 'b3', 'alone'];
        const said = await inOrder(t, world, order.map((name) => fam[name]!));
        const all = [...familiesOf(c.earlier), fam.alone!, fam.b1!, fam.b2!, fam.b3!];
        return { fam, order, said: Object.fromEntries(Object.entries(fam).map(([name, family]) => [name, said[family]])), held: await holds(c, all), third: familiesOf(c.earlier)[2]! };
    };
    for (const where of ['before', 'after', 'closing'] as const) {
        const runs = [await once(where, true), await once(where, false)];
        for (const { fam, order, said, held, third } of runs) {
            // Before B, the page alone is a version older than B; after B closed, or closing it, a version newer than B, its page set B's. B closed by
            // the page alone is over: its pages two and three, sent after, are of no version, and page three is the earlier version's.
            const two = where === 'before' ? fam.b2! : fam.alone!;
            const three = where === 'closing' ? third : fam.b3!;
            assert.deepEqual(held, { stored: [[1, fam.b1!], [2, two], [3, three]], read: [[1, fam.b1!], [2, two], [3, three]], alive: sorted([fam.b1!, two, three]) },
                `${where}, ${order.join(' ')}: one store, nothing else of the earlier version -- its page four outside B's list --, in a passage, a read or a namespace`);
            const aloneFirst = order[0] === 'alone';
            // A version whose first stage runs first writes its pages, a newer one's replacing them after; one that runs after a newer
            // version's has its pages ended older by the newer's. B closed by the page alone with what it had is no version a stage takes: its page
            // one is the page alone's version's, the newer, whichever order is asked, and its page two ended as it came.
            const expected = where === 'before' ? [aloneFirst ? 'written 1' : 'older_version', 'written 1']
                : where === 'after' ? ['written 1', aloneFirst ? 'older_version' : 'written 1'] : ['written 1', 'older_version'];
            assert.deepEqual([said.alone, said.b2], expected, `${where}, ${order.join(' ')}: what each page came to`);
        }
    }
});

test('one memory id, through the client and the boundary: a page sent under the memory id of a page the core admitted is refused, 409 memory_id_taken, the client stopping at it -- nothing of it in a passage, a read, a job or the namespaces --, and sent again under a new memory id, its key the same, written; a memory of no source written again under its id is its document\'s next version, the last admitted write\'s, the older\'s namespace retired', WAITS, async (t) => {
    const document = writeDocument('report', 2, 80);
    const { world, session, settled } = await worldOf(t, document.persons);
    const sql = world.h.scratch.sql;
    const first = await send(world, session, document.sourceDoc, document.pages);
    await settled();
    const held = async () => ({ stored: await stored(world, document.sourceDoc), read: await read(world, document.sourceDoc), jobs: (await sql`SELECT 1 FROM core.ingest_jobs`).length });
    const before = await held();
    const taken = first.pages[0]!.memoryId;
    const page = { number: 3, content: `${document.pages[1]}\nA third page, under the first page's memory id.` };
    const refused = await send(world, session, document.sourceDoc, [{ ...page, memoryId: taken }]).then(() => null, (error: unknown) => error);
    assert.ok(refused instanceof PageRefused, String(refused));
    assert.deepEqual([refused.status, refused.code, refused.page, refused.memoryId, refused.openVersion], [409, 'memory_id_taken', 3, taken, null]);
    assert.deepEqual(await held(), before, 'nothing of it: no passage, no read, no job');
    // Sent again under a new memory id, the stop's key kept: the refusal left nothing, so the key names no job yet.
    const again = await send(world, session, document.sourceDoc, [{ ...page, idempotencyKey: refused.idempotencyKey }]);
    await settled();
    assert.notEqual(again.pages[0]!.memoryId, taken);
    assert.deepEqual(await stored(world, document.sourceDoc), [...before.stored, [3, again.pages[0]!.memoryId]]);
    // A memory of no source, written again under its id: the next version of its document of one page, the last admitted write's, and
    // the older's namespace goes with its passage, where the newer's lives.
    const M = newMemoryId();
    const w1 = await world.ingest(session, `${document.pages[0]}\nA note, its first writing.`, { memoryId: M });
    const w2 = await world.ingest(session, `${document.pages[0]}\nA note, written again.`, { memoryId: M });
    assert.deepEqual([w1.status, w2.status], [202, 202], JSON.stringify([w1.body, w2.body]));
    await settled();
    const [memory] = await sql<Array<{ version: number; received_version: number }>>`SELECT version, received_version FROM core.documents WHERE source_doc = ${`mem_${M}`}`;
    assert.deepEqual([memory!.received_version, memory!.version], [2, 2], 'two versions received, the newer the one a reader sees');
    assert.deepEqual(await stored(world, `mem_${M}`), [[1, M]], 'one page, under the memory id');
    const passage = await sql<Array<{ text: string; tier3_ns: string }>>`SELECT p.text, p.tier3_ns FROM core.passages p JOIN core.documents d USING (project_id, document_id)
        WHERE d.source_doc = ${`mem_${M}`} ORDER BY p.ordinal`;
    assert.ok(passage.some((p) => p.text.includes('A note, written again.')) && !passage.some((p) => p.text.includes('its first writing')), 'the newer write\'s text, and nothing of the older\'s');
    assert.deepEqual((await sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE memory_id = ${M} AND generating_call IS NULL ORDER BY ns`).map((r) => r.ns),
        [...new Set(passage.map((p) => p.tier3_ns))], 'the newer\'s namespace alone lives, the older\'s retired with its passage');
    assert.deepEqual(await read(world, `mem_${M}`), [[1, M]], 'a member reads the memory once');
});

/** A document of three pages sent alone, the answer to its second lost once the core had it: stopped at page two, which the core wrote. */
async function stoppedAtTwo(t: TestContext, run: number) {
    const document = writeDocument('report', 3, run);
    const { world, session, settled } = await worldOf(t, document.persons);
    const stopped = await send(world, session, document.sourceDoc, document.pages, { fail: { at: 2, lost: true } }).then(() => null, (error: unknown) => error);
    assert.ok(stopped instanceof DocumentStopped && !(stopped instanceof PageRefused), String(stopped));
    assert.deepEqual([stopped.page, stopped.ingested.map((p) => p.number)], [2, [1]]);
    await settled();
    assert.deepEqual((await stored(world, document.sourceDoc)).map(([page]) => page), [1, 2], 'page two is in the core');
    // Resumed from page two, its number, its memory id and its key as the stop names them, and the page after it.
    const resume = async () => send(world, await world.signIn(), document.sourceDoc, [
        { content: document.pages[1] as string, number: 2, memoryId: stopped.memoryId, idempotencyKey: stopped.idempotencyKey },
        { content: document.pages[2] as string, number: 3 },
    ]);
    return { document, world, settled, stopped, resume };
}

test('a document stopped at a page whose answer was lost, resumed from it within its job\'s retention, under its memory id and its key: the job of the first time, and the document goes on', WAITS, async (t) => {
    const { document, world, settled, stopped, resume } = await stoppedAtTwo(t, 90);
    const resumed = await resume();
    assert.deepEqual(resumed.pages.map((p) => [p.number, p.repeated]), [[2, true], [3, false]]);
    await settled();
    assert.deepEqual((await stored(world, document.sourceDoc)).map(([page, family]) => [page, page !== 2 || family === stopped.memoryId]), [[1, true], [2, true], [3, true]]);
});

test('a document stopped at a page whose answer was lost, resumed from it once its job\'s row is swept -- a retention on, under its memory id and its key as the stop names them --: the same request still, no other write under its memory id, admitted again, and the document goes on', WAITS, async (t) => {
    const { document, world, settled, stopped, resume } = await stoppedAtTwo(t, 91);
    // A retention and an hour on, the worker's sweep takes the ended jobs' rows, page two's and its versions' stages among them; its memory
    // id's row stays.
    world.h.clock.advance(INGEST_JOBS_RETENTION_MS + 3_600_000);
    const [{ n: ended }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE state NOT IN ('queued', 'running', 'held')`;
    assert.equal(await sweepIngestJobs(world.h.database.db, new Date(world.h.clock.now() - INGEST_JOBS_RETENTION_MS), 100), ended);
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs WHERE memory_id = ${stopped.memoryId}`).length, 0, 'page two\'s job swept');
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.memory_ids WHERE memory_id = ${stopped.memoryId}`).length, 1);
    const resumed = await resume();
    // No job answers the key any more: page two is admitted again, a job of its own, its first job ended a retention before.
    assert.deepEqual(resumed.pages.map((p) => [p.number, p.repeated]), [[2, false], [3, false]]);
    await settled();
    assert.deepEqual((await stored(world, document.sourceDoc)).map(([page, family]) => [page, page !== 2 || family === stopped.memoryId]), [[1, true], [2, true], [3, true]],
        'every page in the core, page two under its memory id');
});

test('the order of admission, through the boundary: a page sent alone after a version whose first stage never runs is a version of its set with its page, and takes its pages; two pages sent alone before a version, inside its list and outside it, and a third version after a page sent alone that closed the second, each in two orders: one store', WAITS, async (t) => {
    const persons = Array.from({ length: 6 }, (_, run) => writeDocument('report', 4, 60 + run).persons).flat();
    const world = await sealedWorld(t, { double: { names: persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const sql = world.h.scratch.sql;
    // A version whose first stage never runs: B admitted whole -- its three pages, complete --, its stage held past the test's end; page
    // two sent alone after it, a version of B's set with its page, run: it takes B's pages one and three, held for B, and its own.
    const never = await caseOf(t, world, session, 20);
    const B = versionOf([1, 2, 3]);
    const held: string[] = [];
    for (const page of [1, 2, 3]) held.push(await sendPage(world, session, never.sourceDoc, page, B, `TEST: version B, page ${page}, its stage never run.`));
    const [b] = await sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs WHERE memory_id = ${held[0]!}`;
    await sql`UPDATE core.ingest_jobs SET available_at = ${new Date(world.h.clock.now() + 365 * 86_400_000)} WHERE job_id = ${stageJobOf(b!.document_id, b!.document_version, 1).jobId}`;
    const alone = await sendAlone(world, session, never.sourceDoc, 2, 'TEST: page two sent alone.');
    assert.deepEqual(await inOrder(t, world, [alone, ...held]), { [alone]: 'written 1', [held[0]!]: 'written 1', [held[1]!]: 'older_version', [held[2]!]: 'written 1' });
    assert.deepEqual(await holds(never, [...familiesOf(never.earlier), alone, ...held]), {
        stored: [[1, held[0]!], [2, alone], [3, held[2]!]], read: [[1, held[0]!], [2, alone], [3, held[2]!]],
        // The earlier version's retired, its page four outside the set; B's page two's, ended older by the page alone's version.
        alive: sorted([held[0]!, alone, held[2]!]),
    }, 'B\'s pages one and three, the page alone\'s two; nothing of the earlier version');
    // Two pages sent alone before B, page two inside its list and page four outside it, around B's in two orders of the first stages: B
    // whole, the page outside its list gone with B's first stage, or ended older by it.
    for (const [run, order] of [[21, ['alone2', 'alone4', 'b1', 'b2', 'b3']], [22, ['b1', 'alone4', 'b2', 'alone2', 'b3']]] as const) {
        const c = await caseOf(t, world, session, run);
        const version = versionOf([1, 2, 3]);
        const fam: Record<string, string> = {};
        fam.alone2 = await sendAlone(world, session, c.sourceDoc, 2, 'TEST: page two sent alone.');
        fam.alone4 = await sendAlone(world, session, c.sourceDoc, 4, 'TEST: page four sent alone.');
        for (const page of [1, 2, 3]) fam[`b${page}`] = await sendPage(world, session, c.sourceDoc, page, version, `TEST: version B, page ${page}.`);
        const said = await inOrder(t, world, order.map((name) => fam[name]!));
        const bs = [fam.b1!, fam.b2!, fam.b3!];
        assert.deepEqual(await holds(c, [...familiesOf(c.earlier), ...Object.values(fam)]), { stored: bs.map((f, i): [number, string] => [i + 1, f]), read: bs.map((f, i): [number, string] => [i + 1, f]), alive: sorted(bs) }, order.join(' '));
        assert.deepEqual([said[fam.alone2!], said[fam.alone4!]], order[0] === 'alone2' ? ['written 1', 'written 1'] : ['older_version', 'older_version'], order.join(' '));
    }
    // A third version: V2's page one admitted (list 1-4), a page sent alone that closes it, then V3's two pages (list 1-2). V3 first, or the
    // page alone first: V3 whole either way, nothing of V2, the page alone or the earlier version.
    for (const [run, order] of [[23, ['v3p1', 'v2p1', 'alone', 'v3p2']], [24, ['alone', 'v2p1', 'v3p1', 'v3p2']]] as const) {
        const c = await caseOf(t, world, session, run);
        const [V2, V3] = [versionOf([1, 2, 3, 4]), versionOf([1, 2])];
        const fam: Record<string, string> = { v2p1: await sendPage(world, session, c.sourceDoc, 1, V2, 'TEST: version two, page 1.') };
        world.h.clock.advance(1);
        const closing = await world.ingest(session, 'TEST: page two sent alone.', { provenance: { sourceDoc: c.sourceDoc, pageNumber: '2', docType: 'pdf', closes: V2.id } });
        assert.equal(closing.status, 202, JSON.stringify(closing.body));
        fam.alone = closing.memoryId;
        fam.v3p1 = await sendPage(world, session, c.sourceDoc, 1, V3, 'TEST: version three, page 1.');
        fam.v3p2 = await sendPage(world, session, c.sourceDoc, 2, V3, 'TEST: version three, page 2.');
        const said = await inOrder(t, world, order.map((name) => fam[name]!));
        assert.deepEqual(await holds(c, [...familiesOf(c.earlier), ...Object.values(fam)]), { stored: [[1, fam.v3p1!], [2, fam.v3p2!]], read: [[1, fam.v3p1!], [2, fam.v3p2!]], alive: sorted([fam.v3p1!, fam.v3p2!]) }, order.join(' '));
        // V3 first: V2's page one and the page alone, older versions' writes, ended older by V3's first stage.
        if (order[0] === 'v3p1') assert.deepEqual([said[fam.v2p1!], said[fam.alone!], said[fam.v3p2!]], ['older_version', 'older_version', 'written 1']);
    }
});

test('on the stages: a version whose records\' model answers nothing usable replaces the version before whole all the same at its first stage, the moment of the retirement -- its pages outside its list gone, its own pages its new writes\' --, its brief written, its records\' stage put back to be tried again', WAITS, async (t) => {
    let answer: string | null = null;
    const transport = providerDouble((sent: Attempt) => (sent.caller.startsWith(RECORDS_CALLER) && answer !== null ? { text: answer } : stageAnswer(sent.caller)));
    const document = writeDocument('report', 4, 22);
    const world = await sealedWorld(t, { double: { names: document.persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const worker = await world.worker(t, { concurrency: 1, models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const v1 = await send(world, session, document.sourceDoc, document.pages, { whole: true });
    await worker.ended(3);
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(v1), 'the positive control: the four pages');
    // Version two, pages one and three, every records' answer not JSON: the model's output unusable.
    answer = 'nothing';
    const v2 = await send(world, session, document.sourceDoc, [{ number: 1, content: document.pages[0]! }, { number: 3, content: document.pages[2]! }], { whole: true });
    await worker.ended(6);
    assert.deepEqual(worker.endings.slice(3).map((e) => [e.state, (e as { outcome?: { written?: number; failure?: string } }).outcome?.failure ?? 'written']),
        [['succeeded', 'written'], ['succeeded', 'written'], ['retried', 'UnusableModelOutput']], 'its passages and its brief written, its records\' stage to be tried again');
    assert.deepEqual(await stored(world, document.sourceDoc), byPage(v2), 'pages one and three of version two; two and four, outside the list, retired');
    assert.deepEqual(await read(world, document.sourceDoc), byPage(v2));
    assert.deepEqual(await namespacesOf(world, familiesOf(v1)), { families: [], pieces: 0 });
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories m JOIN core.documents d USING (project_id, document_id) WHERE d.source_doc = ${document.sourceDoc}`;
    assert.equal(n, 0, 'version one\'s records gone with it, version two\'s not yet written');
});

/**
 * The statements and round trips of a document's pages and their versions' stages, counted on the server's log and on the relay as
 * sealedIngest.test.ts counts a memory's: each page's route its two statements and four round trips; a version's stages once its last
 * page has come; the worker's passes apart, two statements and four round trips a wake. Each count is waited for, never slept on.
 */
test('the counts on the socket of a document\'s versions, the route\'s and their stages\': a page of a version sent whole before its last, the route\'s alone; its last page, and the version\'s first stage two statements more a page of it, its brief\'s, and its records\' one more a passage named; a page sent alone over its version, the version before\'s namespaces locked and retired; an empty page alone, the same', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: 'Zorabel Nuvvik', category: 'person' as const }] } });
    const session = await world.signIn();
    const relay = world.h.relay!;
    const database = connectDatabase(relay.url, { max: 4 });
    t.after(() => database.close());
    const worker = await world.worker(t, { database, concurrency: 1 });
    const statements = () => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    const CLAIM = /^with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)/;
    const NEXT_DUE = /^\(select "available_at", false as "lease" from "core"\."ingest_jobs"/;
    const isPass = (text: string) => CLAIM.test(text) || NEXT_DUE.test(text);
    /** The worker's pass after a version's last stage, on the server's log before the counts are read: after the last COMMIT, the next instant due. */
    const passed = async () => {
        for (;;) {
            const logged = statements();
            const committed = logged.lastIndexOf('commit');
            if (committed >= 0 && logged.slice(committed + 1).some((text) => NEXT_DUE.test(text))) break;
            if (t.signal.aborted) throw new Error(`${logged.length} statements`);
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
    };
    /** A page's route, and its version's stages where it completes one: their statements, each stage's, and their round trips but the passes'. */
    const counted = async (content: string, provenance: Record<string, string>, staged: boolean) => {
        const before = relay.counts();
        world.h.log.clear();
        const sent = await world.ingest(session, content, { provenance });
        assert.equal(sent.status, 202, JSON.stringify(sent.body));
        if (staged) {
            assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
            await passed();
        }
        const after = relay.counts();
        const logged = statements();
        const own = logged.filter((text) => !isPass(text));
        const parts = [2];
        for (let at = 2; at < own.length;) {
            const end = own.indexOf('commit', at) + 1;
            assert.ok(end > 0, own.slice(at).join('\n---\n'));
            parts.push(end - at);
            at = end;
        }
        return { statements: parts, roundTrips: after.roundTrips - before.roundTrips - 2 * logged.filter(isPass).length };
    };
    // Warm: the pool's connections opened.
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik.')).status, 202);
    await worker.settled();
    await passed();
    const A: Version = { id: 'a'.repeat(32), pages: '1-2' };
    const page = (n: number, version?: Version) => ({ sourceDoc: 'pdf_00000000000000aa', pageNumber: String(n), docType: 'pdf', ...(version === undefined ? {} : { pages: version.pages, version: version.id }) });
    const counts: Record<string, unknown> = {};
    const note = async (what: string, content: string, provenance: Record<string, string>, staged: boolean) => (counts[what] = await counted(content, provenance, staged));
    assert.deepEqual(await note('a page of a version sent whole, not its last', 'Page one: met Zorabel Nuvvik, who paid $5.00.', page(1, A), false), { statements: [2], roundTrips: 4 },
        'the route\'s alone: its version not complete, no stage');
    // Its first stage: as a memory's (sealedIngest.test.ts, 16 in 29, the pages it takes locked in one statement, its units in one), and a
    // page's registry and its end more for its second page, 18 in 33;
    // its brief's, 12 in 21; its records', a passage's attribution more for the second passage that names the person, 14 in 26.
    assert.deepEqual(await note('the page that completes its version', 'Page two: met Zorabel Nuvvik again.', page(2, A), true), { statements: [2, 18, 12, 14], roundTrips: 4 + 33 + 21 + 26 },
        'the route\'s, then the version\'s three stages');
    // A page sent alone over its version: its page set the version's, page one carried with its vector, no registry and no end of it; the
    // version before's namespaces -- page two's write's, its brief's and its records' -- locked and retired, two statements more.
    assert.deepEqual(await note('a page sent alone over its version', 'Page two again: met Zorabel Nuvvik.', page(2), true), { statements: [2, 18, 12, 14], roundTrips: 4 + 33 + 21 + 26 },
        'its page\'s registry and end, the namespaces\' lock and retirement');
    // An empty page sent alone: a page of the version with no passage, its write's end written 0, and its own namespace retired with the
    // version before's in the same two statements; the brief's and the records' of the two passages carried.
    assert.deepEqual(await note('an empty page sent alone', '', page(3), true), { statements: [2, 18, 12, 14], roundTrips: 4 + 33 + 21 + 26 }, 'the same');
    t.diagnostic(JSON.stringify(counts));
});

// ---------------------------------------------------------------- a version's place, taken at its receipt

/** The core's line of the answer that named `jobId`: a write's 202. */
const answerLineOf = (world: SealedWorld, jobId: string) => world.h.lines.find((line) => line.message === 'http_answered' && (line.outcome as { jobId?: string } | undefined)?.jobId === jobId) as
    { readonly outcome: Readonly<Record<string, unknown>> } | undefined;

/** In every document, the received versions' first pages' tickets rise with their numbers: a version's place is its receipt's. */
async function receivedInTicketOrder(world: SealedWorld): Promise<void> {
    const firsts = await world.h.scratch.sql<Array<{ document_id: string; version: number; first: string }>>`
        SELECT j.document_id, j.document_version AS version, min(j.receipt_ticket)::text AS first FROM core.ingest_jobs j
        WHERE j.project_id = ${PROJECT} AND j.kind = 'page' AND j.document_version >= 1 AND j.version_order = j.document_version
        GROUP BY j.document_id, j.document_version ORDER BY j.document_id, j.document_version`;
    for (let i = 1; i < firsts.length; i++) {
        const [before, after] = [firsts[i - 1]!, firsts[i]!];
        if (before.document_id === after.document_id) assert.ok(BigInt(after.first) > BigInt(before.first), `a version received before an older one: ${JSON.stringify(firsts)}`);
    }
}

// @lesson -- red with the 202 naming the job alone (services/core/src/http/ingestRoute.ts, documentNamed): a writer cannot tell its page's
// document and version from the job, which the sweep takes, nor that its page was overtaken.
test('@lesson an older request held in the masker never replaces a correction received after it: overtaken at its admission, succeeded with nothing written, nothing of it received, held or reserved, its 202 naming its document and version 0, the correction\'s version 1; asked again under its key, its job; a third version after it received and seen', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [] } });
    const session = await world.signIn();
    const worker = await world.worker(t, { concurrency: 1 });
    const DOC = 'pdf_5252525252525252';
    const [OLDER, NEWER, THIRD] = ['TEST old revision entered first', 'TEST corrected revision entered second', 'TEST third revision entered last'];
    const [A, B, C] = ['a'.repeat(32), 'b'.repeat(32), 'c'.repeat(32)];
    const provenance = (version: string) => ({ sourceDoc: DOC, pageNumber: '1', docType: 'pdf', version, pages: '1' });
    let hold!: () => void;
    const held = new Promise<void>((resolve) => { hold = resolve; });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let first = true;
    let firstNamespace: string | null = null;
    world.hooks.onMasked = async (answer) => { if (first) firstNamespace = answer.namespace; };
    world.hooks.afterMask = async () => { if (first) { first = false; hold(); await released; } };
    const visible = async () => (await world.h.scratch.sql<Array<{ version: number; text: string }>>`SELECT d.version, p.text FROM core.documents d
        JOIN core.passages p ON p.project_id = d.project_id AND p.document_id = d.document_id WHERE d.project_id = ${PROJECT} AND d.source_doc = ${DOC} ORDER BY p.ordinal`)
        .map((row) => [row.version, row.text]);
    const older = world.ingest(session, OLDER, { provenance: provenance(A) });
    try {
        await reachedBy(held, older, 'the older request\'s masking');
        assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.document_receipts WHERE project_id = ${PROJECT}`).length, 0, 'the older request in the masker, nothing received');
        world.h.clock.advance(1);
        const newer = await world.ingest(session, NEWER, { provenance: provenance(B) });
        assert.equal(newer.status, 202, JSON.stringify(newer.body));
        assert.ok((await worker.settled()).every((x) => x.state === 'succeeded'));
        assert.deepEqual(await visible(), [[1, NEWER]], 'the positive control: the correction committed while the older request was held');
        release();
        const overtaken = await older;
        assert.equal(overtaken.status, 202, JSON.stringify(overtaken.body));
        assert.deepEqual([overtaken.body.state, overtaken.body.repeated], ['succeeded', false]);
        const [doc] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE project_id = ${PROJECT} AND source_doc = ${DOC}`;
        assert.deepEqual([answerLineOf(world, newer.body.jobId!)?.outcome, answerLineOf(world, overtaken.body.jobId!)?.outcome],
            [{ jobId: newer.body.jobId, documentId: doc!.document_id, version: 1 }, { jobId: overtaken.body.jobId, documentId: doc!.document_id, version: 0, overtaken: true }],
            'their lines: one document, the correction its version 1, the older none, overtaken');
        assert.deepEqual([[newer.body.documentId, newer.body.version], [overtaken.body.documentId, overtaken.body.version]], [[doc!.document_id, 1], [doc!.document_id, 0]],
            'their 202s: the document each was received into, the correction its version 1, the older 0');
        assert.ok((await worker.settled()).every((x) => x.state === 'succeeded'));
        const [job] = await world.h.scratch.sql<Array<{ state: string; outcome: unknown; document_version: number; request: unknown }>>`
            SELECT state, outcome, document_version, request FROM core.ingest_jobs WHERE job_id = ${overtaken.body.jobId ?? ''}`;
        assert.deepEqual([job?.state, job?.outcome, job?.document_version, job?.request], ['succeeded', { written: 0, unchanged: 'older_version' }, 0, null]);
        const receipts = await world.h.scratch.sql<Array<{ version: number; version_id: string }>>`SELECT version, version_id FROM core.document_receipts WHERE project_id = ${PROJECT} ORDER BY version`;
        assert.deepEqual(receipts.map((r) => [r.version, r.version_id]), [[1, B]], 'the correction alone received');
        assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs WHERE project_id = ${PROJECT} AND kind = 'page' AND state = 'held'`).length, 0, 'nothing held');
        assert.ok(firstNamespace !== null);
        assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${PROJECT} AND ns = ${firstNamespace!}`).length, 0, 'no namespace reserved');
        assert.deepEqual(await visible(), [[1, NEWER]], 'the correction, still');
        const again = await world.ingest(session, OLDER, { provenance: provenance(A), memoryId: overtaken.memoryId, idempotencyKey: overtaken.idempotencyKey });
        assert.deepEqual([again.status, again.body.jobId, again.body.state, again.body.repeated, again.body.documentId, again.body.version],
            [202, overtaken.body.jobId, 'succeeded', true, doc!.document_id, 0], 'asked again under its key: its job, its document, version 0');
        world.h.clock.advance(1);
        const third = await world.ingest(session, THIRD, { provenance: provenance(C) });
        assert.equal(third.status, 202, JSON.stringify(third.body));
        assert.ok((await worker.settled()).every((x) => x.state === 'succeeded'));
        assert.deepEqual(await visible(), [[2, THIRD]], 'the control: a version received after the correction, its version 2, seen');
        await receivedInTicketOrder(world);
    } finally {
        release();
        await older.catch(() => {});
        delete world.hooks.afterMask;
    }
});

// ---------------------------------------------------------------- a write's lines and its stages'

test('@lesson a page asked again under its key, its job named by the first statement: its line names the document and the version of the first time, read in that statement', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [] } });
    const session = await world.signIn();
    const DOC = 'pdf_2222aaaa3333bbbb';
    const memoryId = newMemoryId();
    const over = { memoryId, idempotencyKey: randomUUID(), provenance: { sourceDoc: DOC, pageNumber: '1', docType: 'pdf' } };
    const first = await world.ingest(session, 'TEST a page asked twice.', over);
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const [doc] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE project_id = ${PROJECT} AND source_doc = ${DOC}`;
    const again = await world.ingest(session, 'TEST a page asked twice.', over);
    assert.deepEqual([again.status, again.body.jobId, again.body.repeated], [202, first.body.jobId, true], JSON.stringify(again.body));
    assert.equal(world.calls.fingerprint, 1, 'asked again: the fingerprint\'s call, its job named by the first statement');
    assert.deepEqual([first.outcome, again.outcome], [
        { jobId: first.body.jobId, documentId: doc!.document_id, version: 1 }, { jobId: first.body.jobId, repeated: true, documentId: doc!.document_id, version: 1 },
    ]);
});

test('@lesson a version\'s pages\' 202 lines and its stages\' attempt lines name one document, by the core\'s id, and the version\'s number, each stage\'s line its stage, in their order; no line holds a page\'s text, the document\'s id the client gave or a memory id', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [] } });
    const session = await world.signIn();
    const worker = await world.worker(t, { concurrency: 1 });
    const DOC = 'pdf_1111aaaa2222bbbb';
    const version = versionOf([1, 2]);
    const texts = ['TEST the first page of a version whose lines are read', 'TEST the second page of a version whose lines are read'];
    const memories = [await sendPage(world, session, DOC, 1, version, texts[0]!), await sendPage(world, session, DOC, 2, version, texts[1]!)];
    const endings = await worker.settled();
    assert.deepEqual(endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(endings));
    const [doc] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE project_id = ${PROJECT} AND source_doc = ${DOC}`;
    const accepted = world.h.lines.filter((line) => line.message === 'http_answered' && line.operation === 'ingestMemory' && line.status === 202).map((line) => line.outcome as Record<string, unknown>);
    assert.deepEqual(accepted.map((o) => [o.documentId, o.version, o.overtaken]), [[doc!.document_id, 1, undefined], [doc!.document_id, 1, undefined]], 'each page\'s 202: the document, its version');
    const attempts = world.h.lines.filter((line) => line.message === 'job_attempt_ended');
    assert.deepEqual(attempts.map((line) => [line.jobId, line.documentId, line.version, line.stage]), endings.map((e, i) => [e.jobId, doc!.document_id, 1, i + 1]),
        'each stage\'s attempt: the same document and version, its stage, in their order');
    for (const needle of [...texts, DOC, ...memories]) {
        const found = await world.holding(needle);
        assert.ok(found.some((place) => place.startsWith('core.')), `the control: ${needle} kept in a table, ${JSON.stringify(found)}`);
        assert.deepEqual(found.filter((place) => place.endsWith('lines')), [], `${needle} in no line`);
    }
});
