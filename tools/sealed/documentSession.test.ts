// A document's pages masked as one session at the sealed door: the client names each page in clear (GB-Document-Page), the route's
// first statement reads its document's session by it beside the facts, the masker is called with it, and the masked provenance is held
// to the header before anything is written. And what a page sent alone says of those after it (GB-Pages-Follow). Through the core's real boundary and the masker's real server on mTLS, the world's hook
// reading each call as it goes (testing/world.ts). Every name here is invented. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { IngestMaskRequest } from '../../packages/masker-wire/src/index.ts';
import { KNOWN_IDENTITIES_BOUND } from '../../services/core/src/repositories/sealedIngestFacts.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const FIRST = 'Tessaly Vornquist';
const DOUBLE = { names: [{ surface: FIRST, category: 'person' as const }] };
const DOC = 'pdf_5e55105e55105e51';
const OTHER_DOC = 'pdf_5e55105e55105e52';
const V = 'c0ffee00'.repeat(4);

/** A page of DOC unless named: its provenance, of the version given or alone, and its header naming it unless the case names another. */
const pageOf = (n: number, version: string | null = V, doc = DOC) => ({
    provenance: { sourceDoc: doc, pageNumber: String(n), docType: 'pdf', ...(version === null ? {} : { pages: '1-3', version }) },
    documentPage: `${doc}/${n}${version === null ? '' : `/${version}`}`,
});

/** The masker's calls, each as the route sends it. */
function capture(world: SealedWorld): IngestMaskRequest[] {
    const sent: IngestMaskRequest[] = [];
    world.hooks.beforeMask = (request) => { sent.push(request); return request; };
    return sent;
}

const sessionIdOf = async (world: SealedWorld, doc = DOC) => (await world.h.scratch.sql<Array<{ session_id: string }>>`
    SELECT session_id FROM core.documents WHERE project_id = ${PROJECT} AND source_doc = ${doc}`)[0]?.session_id;

test('@lesson a document of three pages sent whole: its first page masked alone, the others in its session -- the core\'s id, never the version\'s, the mark each page\'s first statement read, `last` on the third --, its first page\'s name first in what the second is masked against, past the project\'s newer names; another document, another session', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const sent = capture(world);
    assert.equal((await world.ingest(session, `TEST ${FIRST} signed page one.`, pageOf(1))).status, 202);
    assert.equal(sent[0]?.session, undefined, 'the first page: no document yet, masked alone');
    const id = await sessionIdOf(world);
    assert.match(id ?? '', /^[a-f0-9]{32}$/);
    assert.notEqual(id, V);
    // The project's names, newer than the first page's and as many as the masker is handed: the document's own come first all the same.
    await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, created_at)
        SELECT ${PROJECT}, pg_catalog.lpad(pg_catalog.to_hex(n), 16, '0'), 'name', 'PERSON', pg_catalog.lpad(pg_catalog.to_hex(n), 16, '0') || pg_catalog.repeat('0', 48),
            pg_catalog.now() + pg_catalog.make_interval(secs => n) FROM pg_catalog.generate_series(1, ${KNOWN_IDENTITIES_BOUND}) AS n`;
    assert.equal((await world.ingest(session, 'TEST page two names nobody new.', pageOf(2))).status, 202);
    assert.deepEqual(sent[1]?.session, { id, erasureMark: 0 }, 'the second page: its document\'s session, the mark its first statement read');
    assert.equal(sent[1]?.knownIdentities[0]?.id, world.identityOfName('PERSON', FIRST), 'the first page\'s name first');
    assert.equal(sent[1]?.knownIdentities.length, KNOWN_IDENTITIES_BOUND, 'within the bound');
    // An erasure between the second page and the third: the third names the mark its own first statement read.
    await world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${PROJECT}`;
    assert.equal((await world.ingest(session, 'TEST page three closes it.', pageOf(3))).status, 202);
    assert.deepEqual(sent[2]?.session, { id, erasureMark: 1, last: true }, 'the third page: the version\'s last, under the mark moved');
    // Another document of the writer: masked alone at its first page, then in a session of its own.
    assert.equal((await world.ingest(session, 'TEST another document, page one.', pageOf(1, null, OTHER_DOC))).status, 202);
    assert.equal((await world.ingest(session, 'TEST another document, page two.', pageOf(2, null, OTHER_DOC))).status, 202);
    assert.equal(sent[3]?.session, undefined);
    assert.deepEqual(sent[4]?.session, { id: await sessionIdOf(world, OTHER_DOC), erasureMark: 1 });
    assert.notEqual(sent[4]?.session?.id, id, 'a session a document');
});

test('@lesson the page a request names is the page its masked provenance names, or 400 invalid_request (page_mismatch) and nothing written; a header out of its grammar 400 before any statement or call; no header, the page masked alone (the control); one statement and two round trips more for none', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const sent = capture(world);
    assert.equal((await world.ingest(session, 'TEST page one.', pageOf(1))).status, 202);
    const jobs = async () => Number((await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE project_id = ${PROJECT}`)[0]?.n);
    const before = await jobs();
    const refusedAs = (reply: { readonly status: number; readonly body: unknown }) => [reply.status, (reply.body as { issues?: Array<{ name: string; code: string }> }).issues?.[0]];
    for (const [what, header] of [['another page', `${DOC}/3/${V}`], ['another version', `${DOC}/2/${'0'.repeat(32)}`], ['no version', `${DOC}/2`], ['another document', `${OTHER_DOC}/2/${V}`]]) {
        const reply = await world.ingest(session, 'TEST page two.', { ...pageOf(2), documentPage: header });
        assert.deepEqual(refusedAs(reply), [400, { in: 'header', name: 'gb-document-page', code: 'page_mismatch' }], what);
    }
    assert.equal(await jobs(), before, 'nothing written');
    const calls = world.calls.mask;
    world.h.log.clear();
    for (const header of [`${DOC}/0`, `${DOC}/2147483648`, `pdf_SHOUTING00000000/1`, `${DOC}/1/${V}/more`, `${DOC}/1/${V.toUpperCase()}`]) {
        const reply = await world.ingest(session, 'TEST page two.', { ...pageOf(2), documentPage: header });
        assert.deepEqual(refusedAs(reply), [400, { in: 'header', name: 'gb-document-page', code: 'malformed_document_page' }], header);
    }
    assert.deepEqual([world.calls.mask, world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length], [calls, 0], 'no call to the masker, no statement');
    // The control: the page of an existing document without the header is masked alone, and admitted.
    assert.equal((await world.ingest(session, 'TEST page two.', { provenance: pageOf(2).provenance })).status, 202);
    assert.equal(sent.at(-1)?.session, undefined, 'no header, no session');
    // The cost, the header or none, of a page of a document the core holds: two statements and four round trips, the session a sub-select of the first.
    const relay = world.h.relay!;
    const counting = `pdf_${randomBytes(8).toString('hex')}`;
    assert.equal((await world.ingest(session, 'TEST counting.', pageOf(1, null, counting))).status, 202);
    for (const [n, header] of [[2, true], [3, false]] as const) {
        const counted = relay.counts();
        world.h.log.clear();
        const page = pageOf(n, null, counting);
        assert.equal((await world.ingest(session, 'TEST counted.', header ? page : { provenance: page.provenance })).status, 202);
        const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
        const after = relay.counts();
        assert.deepEqual({ statements: statements.length, roundTrips: after.roundTrips - counted.roundTrips, connections: after.connections - counted.connections },
            { statements: 2, roundTrips: 4, connections: 0 }, statements.join('\n---\n'));
        assert.equal(/"core"\."documents"/.test(statements[0]!), header, 'the document read in the first statement where a page is named');
    }
});

test('@lesson under a key, the session is its app\'s document; a document\'s page beside an end user 400 invalid_request (end_user_with_a_page) before any statement or call, as a document refuses one; her page named by its provenance alone masked alone, in no session', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey({ operations: ['ingest'] });
    const sent = capture(world);
    const minted = await world.endUser();
    for (const n of [1, 2]) {
        const reply = await world.ingest(key, `TEST page ${n}.`, pageOf(n, null));
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
    }
    const sessions = await world.h.scratch.sql<Array<{ owner_kind: string; session_id: string }>>`SELECT owner_kind, session_id FROM core.documents
        WHERE project_id = ${PROJECT} AND source_doc = ${DOC}`;
    assert.deepEqual(sessions.map((row) => row.owner_kind), ['app']);
    assert.deepEqual(sent.map((request) => request.session?.id), [undefined, sessions[0]?.session_id], 'the app\'s document, its session from its second page');
    const calls = world.calls.mask;
    world.h.log.clear();
    const both = await world.ingest(key, 'TEST her page.', { ...pageOf(3, null), endUser: minted });
    assert.deepEqual([both.status, (both.body as { issues?: unknown[] }).issues?.[0]], [400, { in: 'header', name: 'gb-end-user', code: 'end_user_with_a_page' }]);
    assert.deepEqual([world.calls.mask, world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length], [calls, 0], 'no call to the masker, no statement');
    // Her page named by its provenance alone, the header left out: masked alone, as any page sent without it.
    const hers = await world.ingest(key, 'TEST her page.', { provenance: pageOf(1, null).provenance, endUser: minted });
    assert.equal(hers.status, 202, JSON.stringify(hers.body));
    assert.equal(sent.at(-1)?.session, undefined, 'no header, no session');
});

// @lesson -- red with the header taken for said whatever its value (services/core/src/http/sealedIngestRoute.ts), with the word kept of a page of a version
// sent whole (services/core/src/http/ingestWrite.ts, pageOf), or with a request refused for it.
test('@lesson GB-Pages-Follow: true is kept on the job of the page it is said of, one sent alone; any other value of it, and true on a page of a version sent whole or on a memory, is as none, and nothing is refused for it; the masker is not told; asked again with it or without it, the page is the same request, and what it said first stays', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const sent = capture(world);
    /** Whether the write's job keeps that others follow its page. */
    const kept = async (reply: { readonly body: unknown }) => (await world.h.scratch.sql<Array<{ follows: boolean }>>`
        SELECT waiting_since IS NOT NULL AS follows FROM core.ingest_jobs WHERE job_id = ${(reply.body as { jobId: string }).jobId}`)[0]?.follows;
    const document = () => `pdf_${randomBytes(8).toString('hex')}`;
    for (const [value, version, follows] of [
        [undefined, null, false], ['true', null, true], ['false', null, false], ['TRUE', null, false], ['true, true', null, false], ['1', null, false], ['', null, false], ['true', V, false],
    ] as const) {
        const reply = await world.ingest(session, `TEST ${FIRST} signed a page.`, { ...pageOf(1, version, document()), ...(value === undefined ? {} : { pagesFollow: value }) });
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        assert.equal(await kept(reply), follows, `${JSON.stringify(value)}, ${version === null ? 'a page sent alone' : 'a page of a version sent whole'}`);
    }
    const memory = await world.ingest(session, 'TEST a memory, no page of a document.', { pagesFollow: 'true' });
    assert.deepEqual([memory.status, await kept(memory)], [202, false], 'a memory');
    assert.doesNotMatch(JSON.stringify(sent), /follow/i, 'the masker is told nothing of it');
    for (const [first, again] of [['true', undefined], [undefined, 'true']] as const) {
        const page = { ...pageOf(1, null, document()), memoryId: `0${randomBytes(16).toString('hex').slice(1)}`, idempotencyKey: randomUUID() };
        const said = (value: string | undefined) => world.ingest(session, 'TEST asked twice.', { ...page, ...(value === undefined ? {} : { pagesFollow: value }) });
        const [once, twice] = [await said(first), await said(again)];
        assert.deepEqual([once, twice].map(({ status, body }) => [status, (body as { repeated: boolean }).repeated]), [[202, false], [202, true]], 'one request, whatever it says');
        assert.equal((twice.body as { jobId: string }).jobId, (once.body as { jobId: string }).jobId);
        assert.equal(await kept(twice), first === 'true', `said ${String(first)} first, then ${String(again)}`);
    }
});
