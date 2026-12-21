// A document of many pages through the client, the real boundary, the masker's server on mTLS and the worker: one envelope a page, each its
// write, its job and its passages under the page's provenance; a page sent again supersedes that page alone; a person named in full on the
// first page and on the last is one identity on both; and what the envelopes held, in a scan with its sentinel, nowhere in the core but where
// the recognition missed it. A page the client sends alone is a version of its document of its own, its document's newest received before it
// with the page added, and each version's stages write its passages, its brief and its records (the ingest by document): the version a reader
// sees once every stage has ended holds each page as its newest write brought it.
// On the NER's double, which reads every name the document holds: the real model's runs are no suite of this tree.
//
// The world is testing/world.ts; the documents testing/documents.ts. Needs a server, as the suites of services/core/src/repositories/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingestDocument, type DocumentRequest } from '../../packages/client/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { writeDocument } from './testing/documents.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };

/** The client's transport: a request as the client builds it, to the world's listener, its answer as the client reads it. */
const transport = (world: SealedWorld) => async (request: DocumentRequest) => {
    const response = await fetch(`${world.server.url}${request.target}`, { method: request.method, headers: request.headers, body: request.body });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text === '' ? {} : JSON.parse(text) as unknown };
};

/** A wait the client asks for: the world's clock moved by it, never a sleep. */
const waiting = (world: SealedWorld) => async (ms: number) => { world.h.clock.advance(ms); };

/**
 * The version a reader sees of a document: each page its passages hold, and the memory id of the write the page came in, the write whose
 * namespace its passages name -- its dictionary's, reserved at its receipt (core.tier3_namespaces) --, by page.
 */
async function pagesOf(world: SealedWorld, sourceDoc: string): Promise<Array<[number, string]>> {
    const rows = await world.h.scratch.sql<Array<{ page: number; memory_id: string }>>`SELECT DISTINCT p.page, n.memory_id FROM core.passages p
        JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id
        JOIN core.tier3_namespaces n ON n.project_id = p.project_id AND n.ns = p.tier3_ns WHERE d.source_doc = ${sourceDoc} ORDER BY p.page`;
    return rows.map((r) => [r.page, r.memory_id]);
}

test('@lesson a document of ten pages through the client: one envelope and one write a page, each page its provenance, a job each that its version\'s first stage ends; a person named in full on the first page and the last one identity; the sentinel found and no name the recognition read', WAITS, async (t) => {
    const document = writeDocument('contract', 10);
    const names = [
        ...document.persons.flatMap((p) => p.forms.map((surface) => ({ surface, category: 'person' as const }))),
        ...document.organizations.map((surface) => ({ surface, category: 'organization' as const })),
    ];
    const world = await sealedWorld(t, { double: { names } });
    const session = await world.signIn();
    const sent = await ingestDocument({
        origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress,
        sourceDoc: document.sourceDoc, pages: document.pages, send: transport(world), wait: waiting(world), now: world.h.clock.now,
    });
    assert.equal(sent.pages.length, 10);
    assert.deepEqual(sent.pages.map((p) => p.number), Array.from({ length: 10 }, (_, i) => i + 1));
    assert.equal(world.calls.mask, 10, 'one envelope a page');
    // What the core holds of each page before the worker: its job, held, under its write's memory id, its masked content naming the person's
    // one identity; each page a version of its own, its first stage queued beside it.
    const jobs = await world.h.scratch.sql<Array<{ memory_id: string; request: { source: { content: string }; metadata?: Record<string, string> } }>>`SELECT memory_id, request FROM core.ingest_jobs WHERE kind = 'page' ORDER BY enqueued_at, job_id`;
    assert.deepEqual(jobs.map((j) => j.memory_id), sent.pages.map((p) => p.memoryId), 'a job a page, in the pages\' order, each its own write');
    assert.deepEqual(jobs.map((j) => j.request.metadata), sent.pages.map((p) => ({ sourceDoc: document.sourceDoc, pageNumber: String(p.number), docType: 'pdf' })));
    for (const person of document.persons) {
        const id = world.identityOfName('PERSON', person.name);
        for (const page of [0, 9]) assert.ok(jobs[page]!.request.source.content.includes(`_${id}]`), `${person.name} on page ${page + 1}: ${jobs[page]!.request.source.content.slice(0, 300)}`);
    }
    // The worker runs the versions' stages: the newest version, of the ten pages, whole once every stage has ended.
    const worker = await world.worker(t);
    const endings = await worker.settled();
    assert.ok(endings.every((e) => e.state === 'succeeded'), JSON.stringify(endings));
    const [{ version, stage }] = await world.h.scratch.sql<Array<{ version: number; stage: number }>>`SELECT version, stage FROM core.documents WHERE source_doc = ${document.sourceDoc}`;
    assert.deepEqual([version, stage], [10, 3], 'the version of the ten pages, its passages, its brief and its records');
    assert.deepEqual(await pagesOf(world, document.sourceDoc), sent.pages.map((p) => [p.number, p.memoryId]), 'each page\'s passages its own write\'s');
    const ended = await world.h.scratch.sql<Array<{ state: string }>>`SELECT state FROM core.ingest_jobs WHERE kind = 'page' ORDER BY enqueued_at`;
    assert.deepEqual(ended.map((j) => j.state), Array.from({ length: 10 }, () => 'succeeded'), 'each page\'s job ended by the first stage that took it');
    // The scan: no name the recognition read, anywhere the core keeps or says something or a model was shown; the sentinel, the positive control, found.
    for (const { surface } of names) {
        assert.deepEqual(await world.holding(surface), [], surface);
        assert.ok(!worker.prompts.some((prompt) => prompt.includes(surface)), `what the models saw: ${surface}`);
    }
    assert.ok(worker.prompts.some((prompt) => prompt.includes(document.sentinel)) || (await world.holding(document.sentinel)).length > 0, 'the sentinel, in clear on purpose');
    assert.equal(world.h.logger.refusals().total, 0, 'no field of a line refused');
});

test('@lesson a page sent again supersedes that page alone: its earlier write retired, every other page kept; a page is never two envelopes', WAITS, async (t) => {
    const document = writeDocument('report', 4);
    const world = await sealedWorld(t, { double: { names: document.persons.map((p) => ({ surface: p.name, category: 'person' as const })) } });
    const session = await world.signIn();
    const common = { origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress, sourceDoc: document.sourceDoc, send: transport(world), wait: waiting(world), now: world.h.clock.now };
    const first = await ingestDocument({ ...common, pages: document.pages });
    const worker = await world.worker(t);
    await worker.settled();
    assert.deepEqual(await pagesOf(world, document.sourceDoc), byPage(first), 'the positive control: the four pages, each its own write');
    const masked = world.calls.mask;
    const again = await ingestDocument({ ...common, pages: [{ content: `${document.pages[2]!}\nAn addendum to section 3.`, number: 3 }] });
    assert.equal(world.calls.mask - masked, 1, 'the page sent again, one envelope');
    const endings = await worker.settled();
    assert.ok(endings.every((e) => e.state === 'succeeded'), JSON.stringify(endings));
    assert.deepEqual(await pagesOf(world, document.sourceDoc), [[1, first.pages[0]!.memoryId], [2, first.pages[1]!.memoryId], [3, again.pages[0]!.memoryId], [4, first.pages[3]!.memoryId]],
        'the newest version: page three the new write\'s, every other page carried as the version before held it');
    assert.notEqual(again.pages[0]!.memoryId, first.pages[2]!.memoryId, 'the page\'s new version, its own write');
    // The earlier page three's write retired with its passages: no row names its namespace, which is gone with its dictionary.
    const retired = await world.h.scratch.sql`SELECT 1 FROM core.tier3_namespaces WHERE memory_id = ${first.pages[2]!.memoryId}`;
    assert.equal(retired.length, 0, 'its namespace retired');
});

/** A document's pages as the client sent them, by number: each its write's memory id. */
const byPage = (sent: { readonly pages: ReadonlyArray<{ readonly number: number; readonly memoryId: string }> }): Array<[number, string]> => sent.pages.map((p) => [p.number, p.memoryId]);
