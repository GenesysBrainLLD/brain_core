// The edge's REST forms on the real servers and tables: the ingest of a
// client that does not seal and a job's state, through the masker's edge listener, its two calls to the core on mTLS, one statement each,
// the core's real tables. Each refusal beside the request that passes, each zero beside the place a canary is found.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import { connect as connectTls } from 'node:tls';
import { isVocabularyEntry } from '../../packages/gbtag/src/index.ts';
import { ADMISSION_TICKET_HEADER, MAX_CONTENT_UNITS, MAX_ENTITY_ANCHORS, SERVICE_IDENTITY, isEdgeAdmitAnswer, type EdgeAdmitAnswer } from '../../packages/masker-wire/src/index.ts';
import { problemOf, WRITING_OF_A_VERSION } from '../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { mintTicket, ticketKeyOf, verifyTicket } from '../../services/core/src/http/admissionTicket.ts';
import { PostgresSessionStore } from '../../services/core/src/repositories/authenticationSessions.ts';
import { publishGeneration } from '../../services/core/src/repositories/identityGenerations.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { createSubjectSessions } from '../../services/core/src/session/subjectSessions.ts';
import { CoreUnavailable, createEdgeCore } from '../../services/masker/src/edge/core.ts';
import { sha256Hex } from '../../services/masker/src/edge/request.ts';
import { EDGE_DEADLINE_MS } from '../../services/masker/src/edge/server.ts';
import { letters, nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { contentTokens, MAX_MODEL_TOKENS } from '../../services/masker/src/ner/tokens.ts';
import { EDGE_HOST, OTHER, PROJECT, SPACE, SUBJECT, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';
import { spaceOf } from '../sealed/testing/world.ts';
import { standsWhole } from '../sealed/testing/needles.ts';
import { PAYLOAD_FORMS } from '../../packages/surface/src/payloadForms.ts';

const WAITS = { timeout: 60_000 };
const CANARY = 'Zorabel Nuvvik';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
const TARGET = `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`;
const INGEST = 'edgeIngestMemory';

/** The clients' writes' jobs: each write's page, held, its version's first stage beside it (the ingest by document's receipt) not among them. */
const jobs = async (world: EdgeWorld) => Number((await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'page'`)[0]?.n);

/** The masker's line of the last request it answered at the edge. */
const edgeLine = (world: EdgeWorld) => JSON.parse(world.maskerLines.filter((line) => line.includes('"masker_edge_answered"')).at(-1) ?? '{}') as Record<string, unknown>;

/** An ingest at the edge: its key a new one unless given, its body the content's. */
function ingest(world: EdgeWorld, bearer: string, body: Record<string, unknown>, over: { readonly key?: string; readonly headers?: Record<string, string> } = {}) {
    return world.request('POST', TARGET, { bearer, body, headers: { 'idempotency-key': over.key ?? randomUUID(), ...over.headers }, operationId: INGEST });
}

test('the honest ingest from the edge: 202 with its job; the canary nowhere in the core, its tables, its lines, the calls\' bodies; the memory id and a page\'s member found where they go; two calls, one statement each, the credential read with no row lock, the admission\'s one write the subject\'s logout epoch\'s row where it has none, the enqueue behind the subject\'s lock', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const memoryId = newMemoryId();
    const key = randomUUID();
    const provenance = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '7', docType: 'pdf' };
    world.h.log.clear();
    const reply = await ingest(world, bearer, { memoryId, content: `Met ${CANARY} at the harbour.`, provenance }, { key, headers: { 'gb-pages-follow': 'true' } });
    assert.equal(reply.status, 202, reply.text);
    const { jobId, status, state, repeated } = reply.body as { jobId: string; status: string; state: string; repeated: boolean };
    assert.deepEqual([status, state, repeated], ['Accepted', 'queued', false]);
    assert.equal(reply.headers.location, `/v1/projects/${PROJECT}/jobs/${jobId}`);
    assert.deepEqual([reply.headers['cache-control'], reply.headers['x-content-type-options']], ['no-store', 'nosniff']);
    assert.equal(Object.keys(reply.headers).filter((name) => name.startsWith('access-control-')).length, 0, 'no CORS');
    // Two calls, the admission and the enqueue, one statement each at the core.
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/admission', '/v1/ingest']);
    const sent = world.statements();
    assert.equal(sent.length, 2, sent.join('\n'));
    assert.doesNotMatch(sent[0]!, /for (update|share)|update core|update "core"|delete from|pg_advisory/i, 'the admission: no row lock, no subject\'s lock');
    // Its one write, at the subject's first admission: the subject's logout epoch's row.
    assert.deepEqual(sent[0]!.match(/insert into "?core"?\."?[a-z_]+"?/gi)?.map((write) => write.toLowerCase().replaceAll('"', '')), ['insert into core.logout_epochs'], 'the admission: its one write, the epoch\'s row');
    assert.match(sent[1]!, /insert into core\.ingest_jobs/i, 'the enqueue');
    // The enqueue's: the subject's lock, shared, then the epoch's row FOR SHARE (maskedIngest.ts, `actor`).
    assert.match(sent[1]!, /pg_advisory_xact_lock_shared\([\s\S]*core\.logout_epochs e[\s\S]*for share of e/i, 'the enqueue: the subject\'s lock, then the epoch\'s row');
    // The canary: masked, so nowhere the core keeps or says something, nor in what the masker sent it.
    assert.deepEqual(await world.holding(CANARY), [], 'no clear text in the core');
    assert.ok(world.ner.calls.some((call) => call.texts.some((text) => text.includes(CANARY))), 'the positive control: the model read it, at the edge');
    // What the masker does not mask goes where it goes: the memory id and a page's member, in the job's row and in the enqueue's body.
    assert.ok((await world.holding(memoryId)).includes('core.ingest_jobs'), 'the memory id in the job');
    assert.ok((await world.holding('pdf_0123456789abcdef')).includes('core.ingest_jobs'), 'the page\'s document in the job');
    // The sealed door's word that other pages of the document follow is none of this door's: carried to no call, kept on no page.
    assert.ok(world.calls.every((call) => call.headers['gb-pages-follow'] === undefined), 'in no call');
    const [held] = await world.h.scratch.sql<Array<{ state: string; waiting_since: Date | null }>>`SELECT state, waiting_since FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    assert.deepEqual([held?.state, held?.waiting_since], ['held', null], 'the page\'s job, with no such word');
    // The bearer never left the masker: its digest is what the admission carried.
    assert.deepEqual((await world.holding(bearer)).filter((where) => where !== 'core.authentication_sessions'), [], 'the bearer in no call, no line');
    assert.ok(world.calls[0]!.body.toString('utf8').includes(bearerSecretHash(bearer)), 'the positive control: its digest in the admission');
    // @lesson -- red with the key sent on the enqueue (services/masker/src/edge/core.ts, enqueue): the operation's key never leaves the
    // masker either, its SHA-256 the admission's and the ticket's alone, in no call of the channel, no table and no line of the core.
    assert.ok(world.calls.every((call) => !JSON.stringify(call.headers).includes(key) && !call.body.toString('utf8').includes(key)), 'the key in no call');
    assert.deepEqual(await world.holding(key), [], 'the key in no table, no line, no answer of the core');
    assert.ok(world.calls[0]!.body.toString('utf8').includes(sha256Hex(key)), 'the positive control: its digest in the admission');
    assert.equal(await jobs(world), 1);
});

// @lesson -- red with the edge's write masked under no profile, or another than its admission read (services/masker/src/edge/work.ts,
// edgeIngest): a write at the edge masking every category whatever the project's administrators switched off, its stamp naming version 0.
test('@lesson a write at the edge is masked under the project\'s masking profile its admission read, and its stamp names it', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await world.h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['person']::text[], masking_version = 1 WHERE project_id = ${PROJECT}`;
    const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY} at the harbour.` });
    assert.equal(reply.status, 202, reply.text);
    const [row] = await world.h.scratch.sql<Array<{ content: string; masked_by: string }>>`SELECT j.request -> 'source' ->> 'content' AS content, n.masked_by
        FROM core.ingest_jobs j JOIN core.tier3_namespaces n ON n.job_id = j.job_id WHERE j.job_id = ${(reply.body as { jobId: string }).jobId}`;
    assert.deepEqual([row?.content, (JSON.parse(row!.masked_by) as { readonly profile: unknown }).profile], [`Met ${CANARY} at the harbour.`, { version: 1, off: ['person'] }]);
});

test('@lesson the edge\'s ingest bounds a page as the envelope\'s does (calls/ingestMask.ts, maskWithoutEnvelope, the one bound of both paths): at the model\'s tokens and one token past them the content is read, 202, the model reading it in its windows; one unit past the content\'s units, 413 content_too_long, no call to the model, no enqueue, no job', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    // Words of one token, "1", and a full stop, two (the word start and the mark): at the bound and one token past it, both within the
    // content's units, so that only the tokens' bound tells them apart.
    const at = `${'1 '.repeat(MAX_MODEL_TOKENS - 2)}.`;
    const past = `${'1 '.repeat(MAX_MODEL_TOKENS - 1)}.`;
    assert.deepEqual([contentTokens(at), contentTokens(past), past.length <= MAX_CONTENT_UNITS], [MAX_MODEL_TOKENS, MAX_MODEL_TOKENS + 1, true]);
    for (const content of [at, past]) {
        const asked = world.ner.calls.length;
        const read = await ingest(world, bearer, { memoryId: newMemoryId(), content });
        assert.equal(read.status, 202, read.text);
        assert.ok(world.ner.calls.length > asked, 'the model read the content');
    }
    const asked = world.ner.calls.length;
    const paths = world.calls.length;
    const refused = await ingest(world, bearer, { memoryId: newMemoryId(), content: `${'1 '.repeat(MAX_CONTENT_UNITS / 2)}.` });
    assert.deepEqual([refused.status, (refused.body as { code: string }).code], [413, 'content_too_long'], refused.text);
    assert.equal(world.ner.calls.length, asked, 'no call to the model');
    assert.deepEqual(world.calls.slice(paths).map((call) => call.path), ['/v1/edge/admission'], 'the admission alone, no enqueue');
    assert.ok(world.maskerLines.some((line) => /"refusal":"content_too_long"/.test(line)), 'the refusal on the masker\'s line');
    assert.equal(await jobs(world), 2, 'the read contents\' jobs alone');
});

// @lesson -- red with a content whose identities a row cannot take answered at the edge without its cause (services/masker/src/edge/
// work.ts, maskingRefused): the client that reads the issue's code to send the page smaller finds none.
test('@lesson a page whose identities are more than a row takes, at the REST edge: 413 content_too_long naming too_many_identities at /content, the admission alone, no job; one fewer, a 202', WAITS, async (t) => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => `Adam Qzx${letters(i)}`);
    const world = await edgeWorld(t, { double: { names: names(MAX_ENTITY_ANCHORS + 1).map((surface) => ({ surface, category: 'person' as const })) } });
    const { bearer } = await world.child();
    const read = await ingest(world, bearer, { memoryId: newMemoryId(), content: names(MAX_ENTITY_ANCHORS).map((name) => `${name} signed.`).join(' ') });
    assert.equal(read.status, 202, read.text);
    const paths = world.calls.length;
    const refused = await ingest(world, bearer, { memoryId: newMemoryId(), content: names(MAX_ENTITY_ANCHORS + 1).map((name) => `${name} signed.`).join(' ') });
    const body = refused.body as { code: string; issues?: unknown };
    assert.deepEqual([refused.status, body.code, body.issues], [413, 'content_too_long', [{ path: '/content', code: 'too_many_identities' }]], refused.text);
    assert.deepEqual(world.calls.slice(paths).map((call) => call.path), ['/v1/edge/admission'], 'the admission alone, no enqueue');
    assert.equal(await jobs(world), 1, 'the read page\'s job alone');
});

// @lesson -- red with a page's call at the edge not paced by its time, its enqueue's time not kept, its own work weighed against a budget
// an admission shortened rather than the edge's deadline, or its end, its own work its whole time past the model's last request, answered
// deadline_exceeded (services/masker/src/edge/work.ts, edgeIngest: its call's time and its last word).
test('@lesson a page\'s call at the REST edge is paced by its own time and named at its end: a request its time left does not hold by those it read is never sent, 413 content_too_long naming content_too_slow at /content; its admission\'s time kept for its enqueue, and a budget it shortened no work of the page\'s; its deadline met after the model\'s last request, content_too_slow; no job', WAITS, async (t) => {
    const slowPage = `Met ${CANARY} at the pier. `.repeat(Math.ceil(5_600 / 26));
    const refusedSlow = (answer: { status: number; body: unknown; text: string }) => {
        const body = answer.body as { code: string; issues?: unknown };
        assert.deepEqual([answer.status, body.code, body.issues], [413, 'content_too_long', [{ path: '/content', code: 'content_too_slow' }]], answer.text);
    };
    // Two windows, each request 15,000 of the edge's 25,000 ms by the masker's clock: the second, held to take as long, is never sent.
    const double = nerDouble(DOUBLE);
    const advance = { by: (_ms: number) => {}, ms: 15_000 };
    const slow = { identity: double.identity, maxChars: double.maxChars, detect: (texts: readonly string[], signal: AbortSignal) => { advance.by(advance.ms); return double.detect(texts, signal); } };
    const paced = await edgeWorld(t, { ner: slow, harnessDurations: true });
    advance.by = (ms) => paced.h.clock.advance(ms);
    const { bearer } = await paced.child();
    refusedSlow(await ingest(paced, bearer, { memoryId: newMemoryId(), content: slowPage }));
    assert.equal(double.calls.length, 1, 'the second request never sent');
    assert.equal(await jobs(paced), 0, 'no job');
    // An admission that took 13,000 ms: as long kept for the enqueue, the masking has no time left, 503 deadline_exceeded, the model unasked.
    paced.hooks.afterAdmit = (answer) => { paced.h.clock.advance(13_000); return answer; };
    const late = await ingest(paced, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.deepEqual([late.status, (late.body as { code: string }).code, double.calls.length], [503, 'deadline_exceeded', 1], late.text);
    assert.equal(await jobs(paced), 0, 'no job');
    // An admission of 4,000 ms leaves the masking 17,000 of the edge's 25,000: requests of 10,000 ms, its own work within the deadline, the
    // second not sent, 503 deadline_exceeded, to be sent again.
    paced.hooks.afterAdmit = (answer) => { paced.h.clock.advance(4_000); return answer; };
    advance.ms = 10_000;
    const shortened = await ingest(paced, bearer, { memoryId: newMemoryId(), content: slowPage });
    assert.deepEqual([shortened.status, (shortened.body as { code: string }).code, double.calls.length], [503, 'deadline_exceeded', 2], shortened.text);
    // Its deadline met in its own work past the model, when it seals what it masked, its whole time spent: no wait, no request in flight.
    const meeting = { asked: () => false, fire: () => {} };
    let met = false;
    const sealing = await edgeWorld(t, { double: DOUBLE, harnessDurations: true, random: (n: number) => { if (!met && meeting.asked()) { met = true; meeting.fire(); } return new Uint8Array(randomBytes(n)); } });
    meeting.asked = () => sealing.ner.calls.length > 0;
    meeting.fire = () => { sealing.h.clock.advance(EDGE_DEADLINE_MS); sealing.timer.fireAll(); };
    const child = await sealing.child();
    refusedSlow(await ingest(sealing, child.bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` }));
    assert.ok(met, 'the deadline met past the model');
    assert.equal(await jobs(sealing), 0, 'no job');
});

test('the bearer\'s digest at the edge is the core\'s one derivation: one vector, the masker\'s and the core\'s', () => {
    const bearer = 'gbe_TESTvectorOfTheEdgeDigest0000000000000000000';
    assert.equal(sha256Hex(bearer), bearerSecretHash(bearer));
    assert.notEqual(sha256Hex(bearer), sha256Hex(`${bearer}x`));
});

test('the retry: the same operation asked again is one call, its job of the first time, the fingerprint compared, no NER; another request under its key 422', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const key = randomUUID();
    const body = { memoryId: newMemoryId(), content: `Met ${CANARY}.` };
    const first = await ingest(world, bearer, body, { key });
    assert.equal(first.status, 202, first.text);
    const nerCalls = world.ner.calls.length;
    world.calls.length = 0;
    world.h.log.clear();
    const again = await ingest(world, bearer, body, { key: `"${key}"` });
    assert.equal(again.status, 202, again.text);
    assert.deepEqual(again.body, { ...(first.body as object), repeated: true });
    assert.deepEqual([world.calls.length, world.statements().length, world.ner.calls.length - nerCalls], [1, 1, 0], 'one call, one statement, no model');
    world.calls.length = 0;
    const other = await ingest(world, bearer, { ...body, content: 'Another text.' }, { key });
    assert.deepEqual([other.status, (other.body as { code: string }).code, world.calls.length], [422, 'idempotency_key_reused', 1]);
    assert.equal(await jobs(world), 1);
});

// @lesson -- red without the edge's replaces (services/masker/src/edge/request.ts, EDGE_MEMBERS), the enqueue's 202 read with it (packages/masker-wire,
// isEdgeEnqueued) or the admission's job naming it (edgeRoutes.ts, internalEdgeAdmit): the edge refused the body, or answered the write, or its
// retry from the admission alone, with no word of the replacement; red with the admission's job read without its reason (edgeAdmission.ts,
// replaces_because): the retry of a write that bound nothing said none.
test('@lesson a memory that replaces another at the REST edge: bound, which its 202 says, and the retry from the admission alone the same; a memory none holds not bound, and its retry the same; beside a provenance 400 at /replaces, before any call', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const worker = await world.worker(t);
    const replaced = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST The lease ends in May.' });
    assert.equal(replaced.status, 202, replaced.text);
    await worker.ended(3);
    const { documentId: document } = replaced.body as { documentId: string };
    const key = randomUUID();
    const body = { memoryId: newMemoryId(), content: 'TEST The lease ends in June.', replaces: { document, because: 'changed' } };
    const first = await ingest(world, bearer, body, { key });
    assert.deepEqual([first.status, (first.body as { replacement?: string }).replacement], [202, 'bound'], first.text);
    world.calls.length = 0;
    const again = await ingest(world, bearer, body, { key });
    assert.deepEqual([again.status, again.body, world.calls.length], [202, { ...(first.body as object), state: (again.body as { state: string }).state, repeated: true }, 1], again.text);
    const noneKey = randomUUID();
    const unbound = { memoryId: newMemoryId(), content: 'TEST The deposit is paid.', replaces: { document: `doc_${'0'.repeat(32)}`, because: 'wrong' } };
    const none = await ingest(world, bearer, unbound, { key: noneKey });
    assert.deepEqual([none.status, (none.body as { replacement?: string }).replacement], [202, 'unbound'], none.text);
    world.calls.length = 0;
    const noneAgain = await ingest(world, bearer, unbound, { key: noneKey });
    assert.deepEqual([noneAgain.status, noneAgain.body, world.calls.length], [202, { ...(none.body as object), state: (noneAgain.body as { state: string }).state, repeated: true }, 1],
        noneAgain.text);
    world.calls.length = 0;
    const beside = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST Page one.', provenance: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '1', docType: 'pdf' },
        replaces: { document, because: 'changed' } });
    const refused = beside.body as { code: string; issues: ReadonlyArray<{ path: string }> };
    assert.deepEqual([beside.status, refused.code, refused.issues.map((issue) => issue.path), world.calls.length], [400, 'invalid_request', ['/replaces'], 0], beside.text);
});

// @lesson -- red with the edge's admission answering a write's replacement by its job's binding alone (edgeAdmission.ts, carriedParts' `replaced`;
// ingestJobs.ts, replacedThere): asked again, a write whose bound memory is gone, the deletion's settling never having reached its job, answered bound.
test('@lesson a write asked again at the REST edge whose bound memory is gone with no settling that reached its job: unbound, from its admission', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const worker = await world.worker(t);
    const replaced = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST The lease ends in May.' });
    assert.equal(replaced.status, 202, replaced.text);
    await worker.ended(3);
    const { documentId: document } = replaced.body as { documentId: string };
    const key = randomUUID();
    const body = { memoryId: newMemoryId(), content: 'TEST The lease ends in June.', replaces: { document, because: 'changed' } };
    const first = await ingest(world, bearer, body, { key });
    assert.deepEqual([first.status, (first.body as { replacement?: string }).replacement], [202, 'bound'], first.text);
    // Its stages run, the memory then gone as a write that escaped its deletion's settling meets it: its row taken, its job's binding left.
    await worker.settled();
    await world.h.scratch.sql`DELETE FROM core.documents WHERE document_id = ${document}`;
    const again = await ingest(world, bearer, body, { key });
    assert.deepEqual([again.status, (again.body as { replacement?: string }).replacement, (again.body as { repeated?: boolean }).repeated], [202, 'unbound', true], again.text);
});

// @lesson -- red with the admission's candidate of the replaced memory's Space unread or undecided (edgeAdmission.ts; edgeRoutes.ts,
// replacedSpaces), its Space off the ticket (admissionTicket.ts, `rs`), or the enqueue reading the write's Space (ingestRoute.ts): a memory
// its writer reads in another Space not bound at the edge, or one of a Space it may not read bound or told apart from one none holds, by its
// words or its statements; red with that candidate read on a write that names none (edgeAdmission.ts): a write paid for it.
test('@lesson at the REST edge, a memory its writer reads in another Space is bound, and one of a Space it may not read is answered as one none holds', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const second = await spaceOf(world, 'second', [SUBJECT]);
    const third = await spaceOf(world, 'third', ['stranger']);
    const { bearer } = await world.child();
    const { bearer: strangers } = await world.child('stranger');
    const worker = await world.worker(t);
    const write = (as: string, space: string, body: Record<string, unknown>) =>
        world.request('POST', `/v1/projects/${PROJECT}/spaces/${space}/memories`, { bearer: as, body, headers: { 'idempotency-key': randomUUID() }, operationId: INGEST });
    const readable = await write(bearer, second, { memoryId: newMemoryId(), content: 'TEST The depot of the second Space opens at nine.' });
    const hidden = await write(strangers, third, { memoryId: newMemoryId(), content: 'TEST The depot of the third Space opens at nine.', publishToSpace: true });
    assert.deepEqual([readable.status, hidden.status], [202, 202], readable.text + hidden.text);
    await worker.ended(6);
    const replacing = (document: string) => write(bearer, SPACE, { memoryId: newMemoryId(), content: 'TEST The depot now opens at ten.', replaces: { document, because: 'changed' } });
    const bound = await replacing((readable.body as { documentId: string }).documentId);
    assert.deepEqual([bound.status, (bound.body as { replacement?: string }).replacement], [202, 'bound'], bound.text);
    const words = (answer: { readonly status: number; readonly body: unknown }) => ({ status: answer.status, body: { ...(answer.body as object), jobId: undefined, documentId: undefined } });
    // Answered as one none holds by its words and its time: the same statements, in the same words, and the same round trips.
    const relay = world.h.relay!;
    const told = async (document: string) => {
        await worker.settled();
        world.h.log.clear();
        const before = relay.counts().roundTrips;
        const answer = await replacing(document);
        return { words: words(answer), statements: world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)), roundTrips: relay.counts().roundTrips - before };
    };
    const [unread, none] = [await told((hidden.body as { documentId: string }).documentId), await told(`doc_${'0'.repeat(32)}`)];
    assert.deepEqual(unread, none, 'as one none holds');
    assert.equal((unread.words.body as { replacement?: string }).replacement, 'unbound');
    // A write that names none reads no candidate: its admission's statement as it is, no document read before the masking.
    world.h.log.clear();
    const plain = await write(bearer, SPACE, { memoryId: newMemoryId(), content: 'TEST The depot closes at six.' });
    assert.equal(plain.status, 202, plain.text);
    const [admission] = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    assert.ok(admission !== undefined && !/"core"\."documents"/.test(admission), 'no document read before the masking');
});

// @lesson -- red without the admission's ticket carrying its subject's mandate (edgeRoutes.ts, `ad`; admissionTicket.ts) or the masked route
// handing it the door (ingestRoute.ts): a write at the edge by the project's owner read as a member's.
test('@lesson the edge keeps whether its writer held the project\'s mandate, carried in its admission\'s ticket: the owner\'s write, kept; a member\'s, none', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const mandate = async (subject: string) => {
        const { bearer } = await world.child(subject);
        const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `TEST ${subject}'s note.` });
        assert.equal(reply.status, 202, reply.text);
        const { jobId } = reply.body as { jobId: string };
        return (await world.h.scratch.sql<Array<{ administered: boolean }>>`SELECT administered FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!.administered;
    };
    assert.deepEqual([await mandate('owner'), await mandate(SUBJECT)], [true, false]);
});

// A write asked again under its key is answered by the masker from the admission alone, so the core's line of that admission is the
// one that names its write: the job, the first write's document and version, as the first write's enqueue line does; the first
// admission names none. A request of another body under the key: the same line, the masker's 422 its own. @lesson -- red with the
// admission's line naming nothing (edgeRoutes.ts, internalEdgeAdmit's outcome).
test('an edge write admitted twice under its key: the second admission\'s line names its job, the first write\'s document and its version; the first admission\'s none', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const key = randomUUID();
    const body = { memoryId: newMemoryId(), content: `Met ${CANARY}.` };
    const lines = (operation: string) => world.h.lines.filter((line) => line.message === 'http_answered' && line.operation === operation).map((line) => line.outcome);
    const first = await ingest(world, bearer, body, { key });
    assert.equal(first.status, 202, first.text);
    const again = await ingest(world, bearer, body, { key });
    assert.deepEqual([again.status, again.body], [202, { ...(first.body as object), repeated: true }], again.text);
    const { jobId } = first.body as { jobId: string };
    const [job] = await world.h.scratch.sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    const named = { jobId, documentId: job!.document_id, version: 1 };
    assert.deepEqual([job?.document_version, lines('internalIngestMasked')], [1, [named]], 'the control: the first write\'s enqueue line names its document and version');
    assert.deepEqual(lines('internalEdgeAdmit'), [undefined, named], 'the first admission names none; the second, the first write\'s');
    const other = await ingest(world, bearer, { ...body, content: 'Another text.' }, { key });
    assert.deepEqual([other.status, lines('internalEdgeAdmit').at(-1)], [422, named], 'another body under the key: its admission\'s line the same');
});

test('a bound credential at the edge, a session\'s or a key\'s, is 401 bound_credential_requires_request_proof before its body is read and before any call, whatever the body asks; the same request with a live child passes', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer: session } = await world.h.signIn('member');
    const keys = apiKeyWorld(world.h.scratch);
    const key = await keys.key({ projectId: PROJECT, appId: await keys.app(PROJECT), heldBy: 'owner', spaceIds: [SPACE], createdAt: new Date(world.h.clock.now()) });
    const clear = { memoryId: newMemoryId(), content: `Met ${CANARY}.`, consent: { mode: 'clear' } };
    for (const bound of [session, key.bearer]) {
        // A body no reader takes, and one past the edge's bound: the 401 is answered first, so neither is read.
        for (const rawBody of ['{"not json', JSON.stringify(clear), 'x'.repeat(300 * 1024)]) {
            const reply = await world.request('POST', TARGET, { bearer: bound, rawBody, headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() }, operationId: INGEST });
            assert.deepEqual([reply.status, (reply.body as { code: string }).code], [401, 'bound_credential_requires_request_proof'], reply.text);
            assert.equal(reply.headers['www-authenticate'], 'Bearer');
        }
    }
    assert.deepEqual([world.calls.length, world.ner.calls.length, await jobs(world)], [0, 0, 0], 'no call, no model, no job');
    const { bearer } = await world.child();
    const honest = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.equal(honest.status, 202, honest.text);
});

// @lesson -- red with only an Expect the edge does not meet handled, no 'checkContinue' listener (services/masker/src/edge/server.ts): Node
// answers 100 Continue itself at the head of every request that asks for it, and a client with a bound credential is invited to send its
// clear body, which the edge then drains unread behind its 401. The invitation is the edge's, where it first reads a body.
test('@lesson Expect: 100-continue is answered where the edge first reads the body: a bound credential, application/jose, a body declared past the bound, each refused with no 100 Continue and the body never sent; a live child invited, then 202', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer, mother } = await world.child();
    const keys = apiKeyWorld(world.h.scratch);
    const key = await keys.key({ projectId: PROJECT, appId: await keys.app(PROJECT), heldBy: 'owner', spaceIds: [SPACE], createdAt: new Date(world.h.clock.now()) });
    const payload = Buffer.from(JSON.stringify({ memoryId: newMemoryId(), content: `Met ${CANARY}.` }), 'utf8');
    const head = (credential: string, over: { readonly media?: string; readonly length?: number } = {}) => [`POST ${TARGET} HTTP/1.1`, `host: ${EDGE_HOST}`,
        `authorization: Bearer ${credential}`, `content-type: ${over.media ?? 'application/json'}`, `idempotency-key: ${randomUUID()}`, `content-length: ${over.length ?? payload.length}`, 'expect: 100-continue'];
    const cases: Array<[string, readonly string[], Buffer, string]> = [
        ['a session\'s bound credential', head(mother), payload, 'HTTP/1.1 401 Unauthorized'],
        ['a key\'s bound credential', head(key.bearer), payload, 'HTTP/1.1 401 Unauthorized'],
        ['application/jose', head(bearer, { media: 'application/jose' }), payload, 'HTTP/1.1 415 Unsupported Media Type'],
        ['a body declared past the edge\'s bound', head(bearer, { length: 300 * 1024 }), Buffer.alloc(300 * 1024, 0x20), 'HTTP/1.1 413 Payload Too Large'],
    ];
    for (const [what, sent, body, statusLine] of cases) {
        const reply = await world.continued(sent, body);
        assert.deepEqual([reply.interim, reply.sent, reply.statusLine], [[], false, statusLine], `${what}: ${reply.text}`);
    }
    assert.deepEqual([world.calls.length, world.ner.calls.length, await jobs(world)], [0, 0, 0], 'no call, no model, no job');
    // The control: a live child, invited where its body is read, then admitted, masked and enqueued.
    const honest = await world.continued(head(bearer), payload);
    assert.deepEqual([honest.interim, honest.sent, honest.statusLine], [['HTTP/1.1 100 Continue'], true, 'HTTP/1.1 202 Accepted'], honest.text);
    assert.equal(await jobs(world), 1);
});

test('an edge credential refused by the core: expired, its mother revoked, an MCP host\'s at the REST edge; each 401 at the admission with its challenge, invalid_token, nothing written; the job\'s read the same; the live child the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const expired = await world.child('member', { expiresAt: new Date(world.h.clock.now() + 1_000) });
    const orphan = await world.child();
    await world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE session_id = ${orphan.motherId}`;
    const token = await world.mcpToken();
    world.h.clock.advance(2_000);
    for (const [what, bearer] of [['expired', expired.bearer], ['its mother revoked', orphan.bearer], ['an MCP host\'s token', token.bearer]] as const) {
        world.calls.length = 0;
        const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, world.calls.length, reply.headers['www-authenticate']], [401, 'unauthorized', 1, 'Bearer error="invalid_token"'], `${what}: ${reply.text}`);
        const read = await world.request('GET', `/v1/projects/${PROJECT}/jobs/job_${'0'.repeat(32)}`, { bearer, operationId: 'edgeGetJob' });
        assert.deepEqual([read.status, read.headers['www-authenticate']], [401, 'Bearer error="invalid_token"'], `${what}, the job's read: ${read.text}`);
    }
    assert.equal(world.ner.calls.length, 0, 'no model');
    assert.equal(await jobs(world), 0);
    const live = await world.child();
    assert.equal((await ingest(world, live.bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` })).status, 202);
});

test('what the edge refuses from the request alone, before any call: application/jose 415 before the body, another media 415, a digest or a provider\'s token as the bearer 401, no bearer 401 with its challenge, a key missing or malformed 400, a reserved memory id 400, a consent but masked 400 consent_invalid; absent, masked', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const providerToken = await world.h.idp.token('member');
    const body = () => ({ memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    const cases: Array<[string, () => Promise<{ readonly status: number; readonly body: unknown }>, number, string]> = [
        ['application/jose', () => world.request('POST', TARGET, { bearer, rawBody: 'eyJ.e30..x.y', headers: { 'content-type': 'application/jose', 'idempotency-key': randomUUID() }, operationId: INGEST }), 415, 'unsupported_media_type'],
        ['text/plain', () => world.request('POST', TARGET, { bearer, rawBody: 'x', headers: { 'content-type': 'text/plain', 'idempotency-key': randomUUID() }, operationId: INGEST }), 415, 'unsupported_media_type'],
        ['a digest as the bearer', () => ingest(world, bearerSecretHash(bearer), body()), 401, 'unauthorized'],
        ['the provider\'s token as the bearer', () => ingest(world, providerToken, body()), 401, 'unauthorized'],
        ['no bearer', () => world.request('POST', TARGET, { body: body(), headers: { 'idempotency-key': randomUUID() }, operationId: INGEST }), 401, 'unauthorized'],
        ['a bearer of no edge credential\'s form', () => ingest(world, 'gbe_short', body()), 401, 'unauthorized'],
        ['no key', () => world.request('POST', TARGET, { bearer, body: body(), operationId: INGEST }), 400, 'idempotency_key_required'],
        ['a key of no grammar', () => ingest(world, bearer, body(), { key: 'short' }), 400, 'malformed_idempotency_key'],
        ['a key of letters, digits and dashes, no UUIDv4', () => ingest(world, bearer, body(), { key: 'TEST-idempotency-key-0001' }), 400, 'malformed_idempotency_key'],
        ['a UUID in uppercase', () => ingest(world, bearer, body(), { key: randomUUID().toUpperCase() }), 400, 'malformed_idempotency_key'],
        ['a reserved memory id', () => ingest(world, bearer, { ...body(), memoryId: `8${'0'.repeat(31)}` }), 400, 'memory_id_reserved'],
        ['consent clear', () => ingest(world, bearer, { ...body(), consent: { mode: 'clear' } }), 400, 'invalid_request'],
        ['consent of no mode', () => ingest(world, bearer, { ...body(), consent: {} }), 400, 'invalid_request'],
        ['a member the edge does not take', () => ingest(world, bearer, { ...body(), visibility: 'space' }), 400, 'invalid_request'],
        ['a publication of no boolean', () => ingest(world, bearer, { ...body(), publishToSpace: 'yes' }), 400, 'invalid_request'],
        ['a body not JSON', () => world.request('POST', TARGET, { bearer, rawBody: '{"memoryId":', headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() }, operationId: INGEST }), 400, 'malformed_body'],
    ];
    for (const [what, send, status, code] of cases) {
        const reply = await send();
        assert.deepEqual([reply.status, (reply.body as { code: string }).code], [status, code], `${what}: ${JSON.stringify(reply.body)}`);
    }
    const consentClear = await ingest(world, bearer, { ...body(), consent: { mode: 'clear' } });
    assert.deepEqual((consentClear.body as { issues: unknown }).issues, [{ path: '/consent', code: 'consent_invalid', message: PAYLOAD_FORMS.ingest['/consent'] }]);
    const notBoolean = await ingest(world, bearer, { ...body(), publishToSpace: 'yes' });
    const [issue] = (notBoolean.body as { issues: Array<{ path: string; message?: string }> }).issues;
    assert.ok(issue!.path === '/publishToSpace' && typeof issue!.message === 'string' && !notBoolean.text.includes('yes'), notBoolean.text);
    // The payload's own members by their place and their form, never their value: a memory id, a provenance, an empty content of no page,
    // a speaker and a source off their lists, a replacement of no form.
    for (const [place, over] of [['/memoryId', { memoryId: CANARY }], ['/provenance/sourceDoc', { provenance: { sourceDoc: CANARY } }], ['/content', { content: '' }],
        ['/speaker', { speaker: CANARY }], ['/source', { source: CANARY }], ['/replaces', { replaces: { document: CANARY, because: 'changed' } }]] as const) {
        const refused = await ingest(world, bearer, { ...body(), ...over });
        const issues = (refused.body as { issues: Array<{ path: string; message?: string }> }).issues;
        assert.ok(refused.status === 400 && issues[0]!.path === place && typeof issues[0]!.message === 'string' && !refused.text.includes(CANARY), refused.text);
    }
    const unauthorized = await world.request('POST', TARGET, { body: body(), headers: { 'idempotency-key': randomUUID() }, operationId: INGEST });
    assert.equal(unauthorized.headers['www-authenticate'], 'Bearer');
    assert.deepEqual([world.calls.length, world.ner.calls.length, await jobs(world)], [0, 0, 0], 'no call, no model, no job');
    // The controls: the consent absent, and masked, and a page published to its Space, each enqueued, masked.
    assert.equal((await ingest(world, bearer, body())).status, 202);
    assert.equal((await ingest(world, bearer, { ...body(), consent: { mode: 'masked' } })).status, 202);
    assert.equal((await ingest(world, bearer, { ...body(), publishToSpace: true })).status, 202);
    assert.equal(await jobs(world), 3);
});

test('two Host fields, or two Authorization fields, are 400 before anything else; one of each passes', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const payload = JSON.stringify({ memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    const request = (lines: readonly string[]) => Buffer.from([`POST ${TARGET} HTTP/1.1`, ...lines, 'content-type: application/json', `idempotency-key: ${randomUUID()}`,
        `content-length: ${Buffer.byteLength(payload)}`, 'connection: close', '', payload].join('\r\n'));
    const twoHosts = await world.raw(request([`host: ${EDGE_HOST}`, 'host: elsewhere.example', `authorization: Bearer ${bearer}`]));
    assert.match(twoHosts.statusLine, / 400 /);
    assert.deepEqual(JSON.parse(twoHosts.text).issues, [{ in: 'header', name: 'host', code: 'repeated_field' }]);
    const twoBearers = await world.raw(request([`host: ${EDGE_HOST}`, `authorization: Bearer ${bearer}`, `authorization: Bearer ${(await world.child()).bearer}`]));
    assert.match(twoBearers.statusLine, / 400 /);
    assert.deepEqual(JSON.parse(twoBearers.text).issues, [{ in: 'header', name: 'authorization', code: 'repeated_field' }]);
    assert.equal(world.calls.length, 0, 'no call');
    const once = await world.raw(request([`host: ${EDGE_HOST}`, `authorization: Bearer ${bearer}`]));
    assert.match(once.statusLine, / 202 /, once.text);
});

// @lesson -- red with the place of a body off its form left off the edge's line (edge/server.ts, edge/request.ts, edge/work.ts): who runs the
// installation reads that a write was refused, and not which member was wrong.
test('@lesson a body off its form is refused with its place on the edge\'s line too, one of a closed set, a name of the caller\'s own by no name: a member, one not declared, the consent, a body that is none, a text the masking cannot take', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const right = { memoryId: newMemoryId(), content: 'The depot moved.' };
    for (const [what, body, path, place, code] of [
        ['a member', { ...right, speaker: CANARY }, '/speaker', '/speaker', 'payload_invalid'], ['one not declared', { ...right, [CANARY]: 1 }, '', '', 'unrecognized_keys'], ['the consent', { ...right, consent: CANARY }, '/consent', '/consent', 'consent_invalid'],
        ['a body that is none', [CANARY], '', '', 'invalid_type'], ['half of a surrogate pair', { ...right, content: `${CANARY} \ud800` }, '/content', '/content', 'mask_input_refused'],
    ] as const) {
        const before = world.maskerLines.length;
        const reply = await ingest(world, bearer, body as never);
        const [issue, ...more] = (reply.body as { issues: ReadonlyArray<{ path: string; code: string }> }).issues;
        assert.deepEqual([reply.status, issue?.path, issue?.code, more], [400, path, code, []], `${what}: ${reply.text}`);
        const lines = world.maskerLines.slice(before).filter((line) => line.includes('"masker_edge_answered"'));
        assert.deepEqual(lines.map((line) => (JSON.parse(line) as { place?: string }).place), [place], `${what}: ${lines.join('')}`);
        assert.ok(![reply.text, ...world.maskerLines].some((text) => text.includes(CANARY)), `${what}: nothing of what was written`);
    }
    assert.equal(await jobs(world), 0);
});

// @lesson -- red with what Node's parser refuses at the edge left to Node, or an Expect it does not meet answered with no line (edge/server.ts,
// clientError and checkExpectation): an answer with no id, or an id that leads nowhere. Every other answer's id and line are held by the
// world itself, at each request of these suites (testing/world.ts, named).
test('@lesson a request the edge never handles -- a head of no form, one past its bound, an expectation it does not meet -- is answered with an id as any other, which leads to its one line: no route, its status, no call', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const head = (fields: readonly string[]) => Buffer.from([`GET /v1/openapi.json HTTP/1.1`, `host: ${EDGE_HOST}`, ...fields, 'connection: close', '', ''].join('\r\n'), 'latin1');
    for (const [what, bytes, status, problem] of [
        ['a head of no form', Buffer.from('NO HTTP AT ALL\r\n\r\n'), 400, undefined], ['a header of no form', head(['x-a: \u0007']), 400, undefined],
        ['a head past its bound', head([`x-a: ${'a'.repeat(16 * 1024)}`]), 431, undefined], ['an expectation unmet', head(['expect: 200-ok']), 417, 'expectation_failed'],
    ] as const) {
        const { statusLine, head: answered } = await world.raw(bytes);
        const id = /^gb-request-id: (req_[0-9a-f]{24})$/imu.exec(answered)?.[1] ?? 'none';
        const lines = world.maskerLines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => String(line['logging.googleapis.com/trace']).startsWith(id.slice(4)));
        assert.deepEqual([statusLine.split(' ')[1], lines.length, lines[0]?.message, lines[0]?.route, lines[0]?.status, lines[0]?.problem, lines[0]?.coreCalls],
            [String(status), 1, 'masker_edge_answered', 'no_route', status, problem, 0], `${what}: ${answered}`);
    }
    assert.equal(world.calls.length, 0);
    // One of no form behind a request the edge works on: what Node has written answers the first, under the id it has had since it arrived.
    const { bearer } = await world.child();
    const before = world.maskerLines.length;
    const { statusLine, head: answered } = await world.raw(Buffer.from(`GET /v1/projects/${PROJECT}/spaces HTTP/1.1\r\nhost: ${EDGE_HOST}\r\nauthorization: Bearer ${bearer}\r\n\r\nNO HTTP AT ALL\r\n\r\n`, 'latin1'));
    const id = /^gb-request-id: (req_[0-9a-f]{24})$/imu.exec(answered)?.[1] ?? 'none';
    while (!world.maskerLines.slice(before).some((line) => line.includes('masker_edge_answered'))) await new Promise((resolve) => { setTimeout(resolve, 5); });
    const own = world.maskerLines.slice(before).map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.message === 'masker_edge_answered');
    assert.deepEqual([statusLine.split(' ')[1], own.length, own[0]?.route, String(own[0]?.['logging.googleapis.com/trace']).slice(0, 24)], ['400', 1, 'edge_spaces', id.slice(4)], answered);
});

test('@lesson GB-End-User names an end user of an API key\'s app, and no edge credential is a key: at the REST edge, whatever its value -- an end user\'s id, empty, of no grammar, sent twice --, the core\'s own 400 invalid_request, its issue end_user_of_a_key, on the ingest and the search by curl, a job\'s state and the Spaces, before any byte of the body, any call and any statement, nothing written, the line naming it as the edge\'s other refusals; the same requests without it the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer, mother } = await world.child();
    const endUser = `eu_${randomBytes(12).toString('hex')}`;
    const search = `/v1/projects/${PROJECT}/search`;
    const question = { question: `What did ${CANARY} sign?`, spaces: [SPACE] };
    const payload = () => ({ memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    const issue = [{ in: 'header', name: 'gb-end-user', code: 'end_user_of_a_key' }];
    const line = () => [edgeLine(world).route, edgeLine(world).status, edgeLine(world).problem, edgeLine(world).refusal, edgeLine(world).coreCalls];
    world.h.log.clear();
    const ingested = await world.curl('POST', TARGET, { bearer, headers: { 'idempotency-key': randomUUID(), 'gb-end-user': endUser }, body: payload() });
    assert.equal(ingested.status, 400, ingested.text);
    assert.deepEqual(line(), ['edge_ingest', 400, 'invalid_request', undefined, 0], 'the ingest\'s line: its route, its status and its problem');
    const searched = await world.curl('POST', search, { bearer, headers: { 'gb-end-user': endUser }, body: question });
    assert.equal(searched.status, 400, searched.text);
    assert.deepEqual(line(), ['edge_search', 400, 'invalid_request', undefined, 0], 'the search\'s line');
    // The core's own answer to the header beside a credential that is no key, at its sealed search: the edge's, byte for byte.
    const core = await world.h.request('POST', search, { headers: { authorization: `Bearer ${mother}`, 'content-type': 'application/jose', 'gb-envelope-proof': 'TEST', 'gb-end-user': endUser }, rawBody: 'TEST', proof: false });
    assert.deepEqual([core.status, core.body], [400, { ...problemOf('invalid_request'), issues: issue }], JSON.stringify(core.body));
    assert.deepEqual([JSON.parse(ingested.text), JSON.parse(searched.text)], [core.body, core.body]);
    // Every operation of the REST edge, each refusal held to its declaration, the header of any value.
    const asked = (headers: Readonly<Record<string, string>>, job = `job_${'0'.repeat(32)}`) => [
        () => world.request('POST', TARGET, { bearer, body: payload(), headers: { 'idempotency-key': randomUUID(), ...headers }, operationId: INGEST }),
        () => world.request('POST', search, { bearer, body: question, headers, operationId: 'edgeSearch' }),
        () => world.request('GET', `/v1/projects/${PROJECT}/jobs/${job}`, { bearer, headers, operationId: 'edgeGetJob' }),
        () => world.request('GET', `/v1/projects/${PROJECT}/spaces`, { bearer, headers, operationId: 'edgeListSpaces' }),
    ];
    for (const value of [endUser, '', 'TEST-user-42']) {
        for (const send of asked({ 'gb-end-user': value })) {
            const reply = await send();
            assert.deepEqual([reply.status, reply.body], [400, core.body], `${JSON.stringify(value)}: ${reply.text}`);
        }
    }
    const bytes = Buffer.from(JSON.stringify(payload()), 'utf8');
    const head = (...fields: readonly string[]) => [`POST ${TARGET} HTTP/1.1`, `host: ${EDGE_HOST}`, `authorization: Bearer ${bearer}`, 'content-type: application/json',
        `idempotency-key: ${randomUUID()}`, ...fields, `content-length: ${bytes.length}`];
    const twice = await world.raw(Buffer.concat([Buffer.from([...head(`gb-end-user: ${endUser}`, `gb-end-user: ${endUser}`), 'connection: close', '', ''].join('\r\n')), bytes]));
    assert.deepEqual([twice.statusLine, JSON.parse(twice.text)], ['HTTP/1.1 400 Bad Request', core.body], `sent twice: ${twice.text}`);
    const waits = await world.continued(head(`gb-end-user: ${endUser}`, 'expect: 100-continue'), bytes);
    assert.deepEqual([waits.interim, waits.sent, waits.statusLine], [[], false, 'HTTP/1.1 400 Bad Request'], `the body never invited: ${waits.text}`);
    assert.deepEqual([world.calls.length, world.statements(), world.ner.calls.length, await jobs(world)], [0, [], 0, 0], 'no call, no statement, nothing masked, nothing written');
    // The controls: the same requests without the header, each answered by the core.
    const honest = await world.curl('POST', TARGET, { bearer, headers: { 'idempotency-key': randomUUID() }, body: payload() });
    const found = await world.curl('POST', search, { bearer, body: question });
    assert.deepEqual([honest.status, found.status], [202, 200], `${honest.text}\n${found.text}`);
    const answered: number[] = [];
    for (const send of asked({}, (JSON.parse(honest.text) as { jobId: string }).jobId)) answered.push((await send()).status);
    assert.deepEqual(answered, [202, 200, 200, 200]);
    assert.deepEqual([world.calls.length > 0, world.statements().length > 0, await jobs(world)], [true, true, 2]);
});

// @lesson -- red with the core's issue left off the refusal the edge passes on (services/masker/src/edge/core.ts, issuesOf): a page declaring
// otherwise than its version's at the REST edge is told invalid_request, with no member and no next step.
test('@lesson a page declaring otherwise than its version\'s at the REST edge: the core\'s 400 invalid_request passed on with its issue, the member by its place and the next step, nothing written; declared alike, 202', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const page = (n: number) => ({ memoryId: newMemoryId(), content: `Met ${CANARY} on page ${n}.`, provenance: { sourceDoc: `pdf_${'5d'.repeat(8)}`, pageNumber: String(n), docType: 'pdf' } });
    assert.equal((await ingest(world, bearer, { ...page(1), speaker: 'agent', source: 'said' })).status, 202);
    const written = await jobs(world);
    const refused = await ingest(world, bearer, page(2));
    assert.deepEqual([refused.status, (refused.body as { code?: string }).code, (refused.body as { issues?: unknown }).issues],
        [400, 'invalid_request', [{ path: '/speaker', code: 'writing_mismatch', message: WRITING_OF_A_VERSION }]], refused.text);
    assert.equal(await jobs(world), written, 'nothing written');
    assert.equal((await ingest(world, bearer, { ...page(2), speaker: 'agent', source: 'said' })).status, 202, 'the control');
});

// The speaker's zone at the edge, the hosted MCP's body among its writers: carried into a statement said's receipt; past its bounds, a fraction or no
// number 400 zone_invalid by the masker's own code before any call; and the core's contract holding it again, the edge's enqueue changed
// to carry one past them. @lesson -- red with the edge answering the masker's refusal as any payload's (edge/request.ts, readEdgeIngest):
// invalid_request; red with the core's contract taking any number (contract.ts, writing.zone): the enqueue changed written.
test('@lesson an edge statement said\'s zone is its receipt\'s; one past its bounds, a fraction or no number 400 zone_invalid before any call, and the core\'s contract refusing it again, nothing written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const body = () => ({ memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    const written = { ...body(), source: 'said', zone: -480 };
    assert.equal((await ingest(world, bearer, written)).status, 202);
    const [receipt] = await world.h.scratch.sql<Array<{ zone: number | null }>>`SELECT r.zone FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id)
        WHERE d.source_doc = ${`mem_${written.memoryId}`}`;
    assert.equal(receipt?.zone, -480, 'its receipt\'s zone');
    const before = await jobs(world);
    for (const zone of [841, -721, 540.5, '540', null]) {
        world.calls.length = 0;
        const reply = await ingest(world, bearer, { ...body(), zone });
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, world.calls.length], [400, 'zone_invalid', 0], `${JSON.stringify(zone)}: ${reply.text}`);
    }
    world.hooks.beforeEnqueue = (request) => {
        const sent = request.body as { writing?: Record<string, unknown> };
        return { ...request, body: { ...sent, writing: { ...sent.writing, zone: 841 } } };
    };
    const changed = await ingest(world, bearer, { ...body(), zone: 540 });
    assert.deepEqual([changed.status, (changed.body as { code: string }).code], [400, 'zone_invalid'], changed.text);
    assert.equal(world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.status, 400, 'the core\'s route refused it');
    world.hooks.beforeEnqueue = undefined;
    assert.equal(await jobs(world), before, 'nothing written');
});

test('the reserved memory id the door refuses through the masked ingest: the edge\'s enqueue changed to one, the core\'s 400 memory_id_reserved passed on, nothing written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    world.hooks.beforeEnqueue = (request) => {
        const body = request.body as { source: Record<string, unknown> };
        return { ...request, body: { ...body, source: { ...body.source, memoryId: `9${'a'.repeat(31)}` } } };
    };
    const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.deepEqual([reply.status, (reply.body as { code: string }).code], [400, 'memory_id_reserved'], reply.text);
    assert.equal(world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.status, 400, 'the core\'s route refused it');
    assert.equal(await jobs(world), 0);
    world.hooks.beforeEnqueue = undefined;
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` })).status, 202, 'the control');
});

test('the admission\'s ticket with its scope changed -- another Space, another project -- or past its end, refused by the core, nothing written, the channel\'s failure at the edge; the honest ticket the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const changes: Array<[string, (request: Parameters<NonNullable<EdgeWorld['hooks']['beforeEnqueue']>>[0]) => typeof request]> = [
        ['another Space', (request) => ({ ...request, spaceId: 'elsewhere' })],
        ['another project', (request) => ({ ...request, projectId: OTHER })],
        ['past its end', (request) => { world.h.clock.advance(301_000); return request; }],
    ];
    for (const [what, change] of changes) {
        world.hooks.beforeEnqueue = change;
        const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
        assert.deepEqual([reply.status, (reply.body as { code: string }).code], [503, 'unavailable'], `${what}: ${reply.text}`);
        const outcome = world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.outcome;
        assert.deepEqual(outcome, { reason: what === 'past its end' ? 'ticket_expired' : 'ticket_scope' }, what);
    }
    assert.equal(await jobs(world), 0, 'nothing written');
    world.hooks.beforeEnqueue = undefined;
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` })).status, 202);
});

// @lesson: the enqueue reads no credential -- the admission read it one call before, and the ticket is its word for the request's life --, so
// its refusal is the channel's, its own code (channel_refused): a ticket another core's key minted, one changed on its way, a peer refused.
// Passed on as a credential refused, 401 with invalid_token, it would tell a client holding a live one to get another, its content masked.
// @lesson: the logout's epoch: an ingest the edge admitted before a kill of its subject and
// enqueued after it on its ticket would write its job but for that epoch: a dead credential's 401, as the admission's, never the channel's 503.
test('@lesson an ingest admitted before a logout everywhere of its subject and enqueued after it on its ticket: a dead credential, 401 with invalid_token, the masking done and nothing written; a sign-in after the kill, the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(world.h.database.db), terminator: world.h.idp.terminator, now: world.h.clock.now });
    world.hooks.beforeEnqueue = async (request) => {
        await subjects.revokeSubject(SUBJECT);
        return request;
    };
    world.calls.length = 0;
    const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.headers['www-authenticate']], [401, 'unauthorized', 'Bearer error="invalid_token"'], reply.text);
    assert.deepEqual(world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.outcome, { reason: 'begun_before_kill' }, 'the core refused it on its subject\'s epoch');
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/admission', '/v1/ingest'], 'the two calls, the masking done');
    assert.equal(await jobs(world), 0, 'nothing written');
    world.hooks.beforeEnqueue = undefined;
    const { bearer: again } = await world.child();
    const honest = await ingest(world, again, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.equal(honest.status, 202, `the control, a sign-in after the kill: ${honest.text}`);
    assert.equal(await jobs(world), 1);
});

test('@lesson a ticket the core refuses at the enqueue -- minted under another core\'s key, or changed on its way -- is the channel\'s failure: 503 unavailable with Retry-After, no WWW-Authenticate, the masker\'s line naming it, nothing written; the honest ticket the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const changes: Array<[string, (ticket: string) => string]> = [
        ['minted under another core\'s key', (ticket) => {
            const read = verifyTicket(world.h.ticketKey, ticket, world.h.clock.now());
            assert.ok(read.ok, 'the admission\'s ticket, of the core\'s key');
            return mintTicket(ticketKeyOf(randomBytes(32)), read.ticket);
        }],
        ['changed on its way', (ticket) => {
            const [form, payload, mac] = ticket.split('.') as [string, string, string];
            return `${form}.${payload}.${mac.startsWith('A') ? 'B' : 'A'}${mac.slice(1)}`;
        }],
    ];
    for (const [what, change] of changes) {
        world.hooks.beforeEnqueue = (request) => ({ ...request, ticket: change(request.ticket) });
        world.calls.length = 0;
        const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.headers['retry-after'], reply.headers['www-authenticate']], [503, 'unavailable', '5', undefined], `${what}: ${reply.text}`);
        assert.deepEqual(world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.outcome, { reason: 'ticket_forged' }, `${what}: the core refused the ticket`);
        assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/admission', '/v1/ingest'], `${what}: the two calls, the masking done`);
        assert.deepEqual([edgeLine(world).status, edgeLine(world).problem, edgeLine(world).refusal], [503, 'unavailable', 'enqueue_unauthorized'], `${what}: the masker's line names it`);
    }
    assert.equal(await jobs(world), 0, 'nothing written');
    world.hooks.beforeEnqueue = undefined;
    const honest = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.equal(honest.status, 202, `the control, the honest ticket: ${honest.text}`);
    assert.equal(edgeLine(world).refusal, undefined, 'the control\'s line names no refusal');
});

test('a rotation between the two calls: the core\'s 409 stale_epoch, no job; the edge admits and masks again once, its job under the new epoch; rotated again, 503 unavailable, no job', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    let rotations = 0;
    world.hooks.beforeEnqueue = async (request) => {
        if (rotations === 0) {
            rotations += 1;
            await world.rotate();
        }
        return request;
    };
    const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.equal(reply.status, 202, reply.text);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/admission', '/v1/ingest', '/v1/edge/admission', '/v1/ingest']);
    const enqueues = world.h.answered.filter((a) => a.path === '/v1/ingest');
    assert.deepEqual(enqueues.map((a) => a.status), [409, 202], 'the core refused the first, under the epoch rotated');
    const [{ epoch, ticket }] = await world.h.scratch.sql<Array<{ epoch: number; ticket: string }>>`SELECT (sealed->>'epoch')::int AS epoch, receipt_ticket::text AS ticket FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.equal(epoch, 1, 'the job under the new epoch');
    // One request, one receipt: the admission again carries the first admission's ticket, whose receipt the job keeps.
    const admissions = world.calls.filter((call) => call.path === '/v1/edge/admission').map((call) => JSON.parse(call.body.toString('utf8')) as { priorTicket?: string });
    const tickets = world.calls.filter((call) => call.path === '/v1/ingest').map((call) => verifyTicket(world.h.ticketKey, call.headers[ADMISSION_TICKET_HEADER] ?? '', world.h.clock.now()));
    assert.ok(admissions[0]?.priorTicket === undefined && admissions[1]?.priorTicket === world.calls[1]!.headers[ADMISSION_TICKET_HEADER], 'the first ticket handed back');
    assert.ok(tickets.every((v) => v.ok) && tickets.map((v) => v.ok && String(v.ticket.rt)).every((rt) => rt === ticket), `the job's receipt the first admission's: ${ticket}`);
    // Rotated before every enqueue: the edge's second try meets the epoch moved again, and answers 503.
    world.hooks.beforeEnqueue = async (request) => { await world.rotate(); return request; };
    world.calls.length = 0;
    const again = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.deepEqual([again.status, (again.body as { code: string }).code, again.headers['retry-after']], [503, 'unavailable', '5'], again.text);
    assert.equal(world.calls.length, 4);
    assert.equal(await jobs(world), 1, 'no job more');
});

test('another workspace\'s wraps carried to the masker are refused by its custody, nothing enqueued: 500 internal, the enqueue never called; its own the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const theirs = await world.h.scratch.sql<Array<{ purpose: number; cluster_id: string | null; counter: number; key_id: string; ciphertext: Buffer }>>`
        SELECT purpose, cluster_id, counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${OTHER} ORDER BY purpose`;
    const wire = (row: (typeof theirs)[number]) => ({ purpose: row.purpose, space: row.cluster_id, counter: row.counter, kid: row.key_id, blob: Buffer.from(row.ciphertext).toString('base64url') });
    world.hooks.afterAdmit = (answer) => (answer.ok ? { ok: true, value: { ...answer.value, roots: theirs.filter((r) => r.purpose === 1).map(wire), epochKeys: theirs.filter((r) => r.purpose === 2).map(wire) } } : answer);
    const reply = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.deepEqual([reply.status, (reply.body as { code: string }).code], [500, 'internal'], reply.text);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/admission'], 'no enqueue');
    assert.ok(world.maskerLines.some((line) => /"refusal":"wrap_unopenable"/.test(line)), 'the custody\'s refusal on the masker\'s line');
    assert.equal(await jobs(world), 0);
    world.hooks.afterAdmit = undefined;
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` })).status, 202);
});

test('the NER\'s queue full at the edge: 503 unavailable with Retry-After, no job, no call past the admission; the queue free again, the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: { ...DOUBLE, fail: 'hang' }, turns: { atOnce: 1, waiting: 0 } });
    const { bearer } = await world.child();
    const held = ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    // The first holds the one turn, its model hanging until its deadline; the second finds the queue full.
    while (world.ner.calls.length === 0) await new Promise((resolve) => setImmediate(resolve));
    const busy = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    assert.deepEqual([busy.status, (busy.body as { code: string }).code, busy.headers['retry-after']], [503, 'unavailable', '5'], busy.text);
    assert.ok(world.maskerLines.some((line) => /"refusal":"masker_busy"/.test(line)));
    // The first's deadline, the suite's to fire: 503 deadline_exceeded, its turn given back once its work ends.
    world.timer.fireAll();
    const first = await held;
    assert.deepEqual([first.status, (first.body as { code: string }).code], [503, 'deadline_exceeded'], first.text);
    assert.equal(await jobs(world), 0, 'no job');
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/admission', '/v1/edge/admission'], 'no enqueue');
});

test('the limits per address and in total, before any call: past the address\'s burst 429 with Retry-After, nothing asked of the core; its tokens back, the control', WAITS, async (t) => {
    const world = await edgeWorld(t, {
        double: DOUBLE,
        limits: { perAddress: { perMinute: 60, burst: 2 }, total: { perMinute: 6_000, burst: 600 }, perSubject: { perMinute: 120, burst: 30 }, answer: { perMinute: 12, burst: 10 }, addresses: 10, subjects: 10 },
    });
    const { bearer } = await world.child();
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST one.' })).status, 202);
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST two.' })).status, 202);
    world.calls.length = 0;
    const limited = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST three.' });
    assert.deepEqual([limited.status, (limited.body as { code: string }).code, limited.headers['retry-after']], [429, 'rate_limited', '1'], limited.text);
    assert.equal(world.calls.length, 0, 'no call to the core');
    world.h.clock.advance(1_000);
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST four.' })).status, 202, 'a token back after a second');
});

test('a REST child\'s job read takes none of its subject\'s bucket, though a host\'s every call is held to its app: its ingests past their burst refused (the control), its job\'s state still read, one call each', WAITS, async (t) => {
    const world = await edgeWorld(t, {
        double: DOUBLE,
        limits: { perAddress: { perMinute: 6_000, burst: 600 }, total: { perMinute: 6_000, burst: 600 }, perSubject: { perMinute: 60, burst: 2 }, answer: { perMinute: 6_000, burst: 600 }, addresses: 10, subjects: 10 },
    });
    const { bearer } = await world.child();
    const enqueued = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST one.' });
    const { jobId } = enqueued.body as { jobId: string };
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST two.' })).status, 202);
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST three.' })).status, 429, 'the subject\'s bucket spent');
    for (const time of [1, 2, 3]) {
        world.calls.length = 0;
        const read = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}`, { bearer, operationId: 'edgeGetJob' });
        assert.deepEqual([read.status, (read.body as { jobId: string }).jobId, world.calls.length], [200, jobId, 1], `the read ${time}: ${read.text}`);
    }
});

test('the masker\'s client of the core: a request Node will not send -- a project past Latin-1 in its header -- is CoreUnavailable, nothing reaching the core, its deadline disarmed; a request of the wire the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const client = createEdgeCore({ origin: world.h.service.url, tls: { ...world.h.authority.issue(SERVICE_IDENTITY.masker), ca: world.h.authority.ca }, timer: world.timer });
    const armed = world.timer.armed();
    const answered = world.h.answered.length;
    const enqueue = { ticket: 'TEST', projectId: `TEST\u20ac${randomUUID()}`, spaceId: SPACE, body: {} };
    await assert.rejects(client.enqueue(enqueue, new AbortController().signal), CoreUnavailable);
    assert.deepEqual([world.timer.armed() - armed, world.h.answered.length - answered], [0, 0], 'its deadline disarmed; nothing reached the core');
    // The control: a request of the wire, the core's own refusal.
    const { bearer } = await world.child();
    const before = world.h.answered.length;
    const read = await client.readJob({ credentialDigest: sha256Hex(bearer), audience: 'edge-rest', projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` }, new AbortController().signal);
    assert.deepEqual([read.ok ? 'answered' : read.refusal.code, world.h.answered.length - before], ['job_not_found', 1]);
});

test('the edge\'s connections: an address\'s at most its bound, one past them closed at its accept; one with no request -- no TLS, or TLS and nothing sent -- closed at its first request\'s deadline, the suite\'s timer; at the stop closed at once, the stop held by none; a request on a connection of its own the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, connectionsPerAddress: 3 });
    const { bearer } = await world.child();
    const held = (socket: Socket) => {
        socket.on('error', () => {});
        return { socket, closed: new Promise<void>((resolve) => socket.once('close', () => resolve())) };
    };
    const tcp = () => new Promise<ReturnType<typeof held>>((resolve) => { const socket = connect(world.edgePort, '127.0.0.1', () => resolve(held(socket))); });
    const secure = () => new Promise<ReturnType<typeof held>>((resolve) => {
        const socket = connectTls({ host: '127.0.0.1', port: world.edgePort, servername: EDGE_HOST, ca: world.edgeCa }, () => resolve(held(socket)));
    });
    const armedBefore = world.timer.armed();
    const idle = [await tcp(), await tcp(), await tcp()];
    // The address holds its three: a fourth is closed at its accept, nothing asked of the core.
    await assert.rejects(ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST past the bound.' }));
    assert.deepEqual([world.calls.length, world.timer.armed() - armedBefore], [0, 3], 'no call; the three deadlines armed');
    // Their deadlines, the suite's to fire: each closed; the address's room back.
    assert.equal(world.timer.fireAll(), 3);
    await Promise.all(idle.map((one) => one.closed));
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST the control.' })).status, 202, 'the control');
    // TLS and nothing sent: its deadline the same.
    const quiet = await secure();
    assert.equal(world.timer.armed() - armedBefore, 1);
    world.timer.fireAll();
    await quiet.closed;
    // At the stop: a connection with no request, in its handshake or past it, closed at once, no timer fired.
    const atStop = [await tcp(), await secure()];
    await world.masker.close();
    await Promise.all(atStop.map((one) => one.closed));
});

// @lesson -- red with the later stages answered at the edge to whoever did not ask for them (services/core/src/http/edgeRoutes.ts).
test('@lesson the job\'s state from the REST edge: one call, one statement, its fields chosen, its later stages where they are named alone, Retry-After while it waits; another\'s job 404; its audience the REST edge\'s', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const enqueued = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` });
    const { jobId } = enqueued.body as { jobId: string };
    world.calls.length = 0;
    world.h.log.clear();
    const read = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}?fields=attempts`, { bearer, operationId: 'edgeGetJob' });
    assert.equal(read.status, 200, read.text);
    assert.deepEqual(read.body, { jobId, state: 'queued', attempts: 0 });
    assert.equal(read.headers['retry-after'], '2');
    assert.deepEqual([world.calls.length, world.statements().length], [1, 1]);
    // Its version's later stages, as the core's own route says them (services/core/src/http/jobStages.test.ts): none begun, then both ended.
    const later = async () => (await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}?fields=laterStages`, { bearer, operationId: 'edgeGetJob' })).body as {
        readonly state: string; readonly laterStages: ReadonlyArray<{ readonly stage: number; readonly state: string }>;
    };
    assert.deepEqual(await later(), { jobId, state: 'queued', laterStages: [] });
    const worker = await world.worker(t);
    await worker.ended(3);
    const whole = await later();
    assert.deepEqual([whole.state, whole.laterStages.map(({ stage, state }) => [stage, state])], ['succeeded', [[2, 'succeeded'], [3, 'succeeded']]]);
    const unasked = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}`, { bearer, operationId: 'edgeGetJob' });
    assert.deepEqual(Object.keys(unasked.body as object).sort(), ['attempts', 'documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'outcome', 'state', 'version']);
    const other = await world.child('owner');
    const theirs = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}`, { bearer: other.bearer, operationId: 'edgeGetJob' });
    assert.deepEqual([theirs.status, (theirs.body as { code: string }).code], [404, 'job_not_found']);
    const token = await world.mcpToken();
    const crossed = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}`, { bearer: token.bearer, operationId: 'edgeGetJob' });
    assert.deepEqual([crossed.status, (crossed.body as { code: string }).code], [401, 'unauthorized'], 'an MCP host\'s token at the REST edge');
    const unknown = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}?fields=request`, { bearer, operationId: 'edgeGetJob' });
    assert.deepEqual([unknown.status, (unknown.body as { issues: unknown }).issues], [400, [{ in: 'query', name: 'fields', code: 'unknown_field' }]]);
    // A name, an amount and a name padded to a thumbprint's 43 characters as the fields: the edge's refusal naming fields, nothing asked of the core.
    for (const text of ['Tessa Coppervale', '12,500.00 EUR', 'TessaCoppervale'.padEnd(43, 'A')]) {
        world.calls.length = 0;
        world.h.log.clear();
        const lines = world.h.lines.length;
        const masker = world.maskerLines.length;
        const named = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}?fields=${encodeURIComponent(text)}`, { bearer, operationId: 'edgeGetJob' });
        assert.deepEqual([named.status, (named.body as { issues: Array<{ name: string }> }).issues.map((issue) => issue.name), world.calls.length, world.statements().length], [400, ['fields'], 0, 0], text);
        const said = `${named.text}\n${JSON.stringify(world.h.lines.slice(lines))}\n${world.maskerLines.slice(masker).join('\n')}`;
        assert.ok(!said.includes(text) && !said.includes('Coppervale') && !standsWhole(said, '500.00'), `${text}: in no answer nor line`);
    }
    // The job's fields asked past the longest list they make, each once: refused by their length before they are split.
    world.calls.length = 0;
    const long = await world.request('GET', `/v1/projects/${PROJECT}/jobs/${jobId}?fields=${'state,'.repeat(400)}attempts`, { bearer, operationId: 'edgeGetJob' });
    assert.deepEqual([long.status, (long.body as { issues: unknown }).issues, world.calls.length], [400, [{ in: 'query', name: 'fields', code: 'malformed_parameter' }], 0]);
});

test('the edge\'s document with its ETag, 304 when the client holds it; the Protected Resource Metadata naming the authorization server; no route 404, a method its path does not take 405 with Allow, OPTIONS 204 with no CORS', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const document = await world.request('GET', '/v1/openapi.json');
    assert.equal(document.status, 200);
    const paths = Object.keys((document.body as { paths: object }).paths);
    assert.ok(paths.includes('/v1/projects/{projectId}/spaces/{spaceId}/memories') && paths.includes('/v1/projects/{projectId}/search'), 'the edge\'s operations built, the search among them');
    const etag = document.headers.etag as string;
    assert.equal((await world.request('GET', '/v1/openapi.json', { headers: { 'if-none-match': etag } })).status, 304);
    const metadata = await world.request('GET', '/.well-known/oauth-protected-resource/mcp');
    assert.deepEqual(metadata.body, { resource: 'https://edge.suite.example/mcp', authorization_servers: ['https://api.suite.example'], bearer_methods_supported: ['header'] });
    assert.deepEqual([(await world.request('GET', '/v1/nothing')).status, (await world.request('GET', `/v1/projects/${PROJECT}/policy`)).status], [404, 404]);
    const wrong = await world.request('DELETE', TARGET);
    assert.deepEqual([wrong.status, wrong.headers.allow], [405, 'POST, OPTIONS']);
    const options = await world.request('OPTIONS', TARGET, { headers: { origin: 'https://elsewhere.example', 'access-control-request-method': 'POST' } });
    assert.deepEqual([options.status, options.headers.allow], [204, 'POST, OPTIONS']);
    assert.equal(Object.keys(options.headers).filter((name) => name.startsWith('access-control-')).length, 0);
    assert.equal(world.calls.length, 0);
});

test('the honest ingest by curl, its bearer in a header file and never in its arguments: 202', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const reply = await world.curl('POST', TARGET, { bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content: `Met ${CANARY}.` } });
    assert.equal(reply.status, 202, reply.text);
    assert.ok(!reply.argv.join(' ').includes(bearer), 'not in the arguments');
    assert.equal(JSON.parse(reply.text).status, 'Accepted');
    void randomBytes;
});

test('@lesson the registry\'s generation an admission names reaches the stamp of the edge\'s write, the one the enqueue carries to the core: the core\'s own, the published one its admission read, 0 before any publication, a write that taught the registry a name moving none, one more at a publication; an admission that names none, or a generation of no grammar, is no admission the masker reads', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const stamps: unknown[] = [];
    const named: unknown[] = [];
    let admitted: EdgeAdmitAnswer | undefined;
    world.hooks.beforeEnqueue = (request) => {
        stamps.push((JSON.parse((request.body.sealed as { readonly maskedBy: string }).maskedBy) as { readonly registryGeneration: unknown }).registryGeneration);
        return request;
    };
    const admitting = (over: (answer: EdgeAdmitAnswer) => EdgeAdmitAnswer) => {
        world.hooks.afterAdmit = (answer) => {
            if (!answer.ok) return answer;
            admitted ??= answer.value;
            named.push(answer.value.registryGeneration);
            return { ok: true, value: over(answer.value) };
        };
    };
    admitting((answer) => ({ ...answer, registryGeneration: 9 }));
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}.` })).status, 202);
    admitting((answer) => answer);
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY} again.` })).status, 202);
    await world.h.database.db.transaction((tx) => publishGeneration(tx, PROJECT, []));
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY} a third time.` })).status, 202);
    assert.deepEqual(named, [0, 0, 1], 'the core\'s: before any publication, after a write that taught a name, after a publication');
    assert.deepEqual(stamps, [9, 0, 1]);
    // The masker's reader of the admission: a generation is a count, a member every admission names; anything else is the channel failing.
    const real = admitted as EdgeAdmitAnswer | undefined;
    assert.ok(real !== undefined);
    const { registryGeneration: _, ...without } = real;
    assert.equal(isEdgeAdmitAnswer(without), false, 'an admission that names none');
    for (const good of [0, 9]) assert.ok(isEdgeAdmitAnswer({ ...real, registryGeneration: good }), String(good));
    for (const bad of [-1, 1.5, '9', null, Number.MAX_SAFE_INTEGER + 1]) assert.equal(isEdgeAdmitAnswer({ ...real, registryGeneration: bad }), false, String(bad));
});

test('@lesson a page\'s Tier 3 marks reach the enqueue\'s body at the edge and its held job, through the mapper the sealed route shares; a content of no tag, no member', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const bodies: Array<Record<string, unknown>> = [];
    world.hooks.beforeEnqueue = (request) => {
        bodies.push(request.body);
        return request;
    };
    const paid = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}, TEST paid $310.00.` });
    assert.equal(paid.status, 202, paid.text);
    const sent = bodies[0] as { readonly source: Record<string, unknown>; readonly sealed: { readonly namespace: string } };
    const marks = [{ tag: `[AMOUNT_${sent.sealed.namespace}_1]`, personal: false }];
    assert.deepEqual(sent.source.tier3Tags, marks, 'the enqueue\'s body');
    const held = async (jobId: string) => (await world.h.scratch.sql<Array<{ request: { readonly source: Record<string, unknown> } }>>`
        SELECT request FROM core.ingest_jobs WHERE job_id = ${jobId} AND state = 'held'`)[0]?.request.source;
    assert.deepEqual((await held((paid.body as { jobId: string }).jobId))?.tier3Tags, marks, 'the held job');
    // No tag in the content: no member, the body as it was.
    const none = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY} again.` });
    assert.equal(none.status, 202, none.text);
    assert.ok(!Object.hasOwn((bodies[1] as { readonly source: object }).source, 'tier3Tags'));
});

// @lesson -- red with the mapper that carries no vocabulary (packages/masker-wire, maskedIngestBody), and with the contract that reads
// none (contract.ts): the page's entries never reached its held job, and no count of the project could show them.
test('@lesson a page\'s vocabulary reaches the enqueue\'s body at the edge and its held job as the masking\'s entries, one for each phrase of its clear stretches, through the mapper the sealed route shares', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const bodies: Array<Record<string, unknown>> = [];
    world.hooks.beforeEnqueue = (request) => {
        bodies.push(request.body);
        return request;
    };
    const paid = await ingest(world, bearer, { memoryId: newMemoryId(), content: `Met ${CANARY}, TEST paid the rent.` });
    assert.equal(paid.status, 202, paid.text);
    const sent = (bodies[0] as { readonly source: { readonly vocabulary?: readonly string[] } }).source.vocabulary ?? [];
    // "Met" before her tag, then "TEST paid the rent": one phrase, then four words' nine of one to three words.
    assert.equal(sent.length, 1 + 9, `the enqueue's body: ${JSON.stringify(sent)}`);
    assert.ok(sent.every(isVocabularyEntry) && new Set(sent).size === sent.length, 'entries of the grammar, each once');
    const [held] = await world.h.scratch.sql<Array<{ request: { readonly source: Record<string, unknown> } }>>`
        SELECT request FROM core.ingest_jobs WHERE job_id = ${(paid.body as { jobId: string }).jobId} AND state = 'held'`;
    assert.deepEqual(held?.request.source.vocabulary, sent, 'the held job, as the body carried it');
});

// @lesson -- red with the mapper that carries no URL writing (packages/masker-wire, maskedIngestBody): the edge's page reaches its held job
// without its pairs, and an erasure of a person has no way to the writing her URL took.
test('@lesson a page\'s URL writings reach the enqueue\'s body at the edge and its held job, through the mapper the sealed route shares, of two identities its anchors tag: a name its prose writes, which a URL writes otherwise; a page of none, no member', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: { names: [{ surface: 'Avery Quill', category: 'person' as const }] } });
    const { bearer } = await world.child();
    const bodies: Array<Record<string, unknown>> = [];
    world.hooks.beforeEnqueue = (request) => {
        bodies.push(request.body);
        return request;
    };
    const signed = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'Avery Quill signed. See https://example.org/staff/avery-quill' });
    assert.equal(signed.status, 202, signed.text);
    const sent = (bodies[0] as { readonly source: Record<string, unknown> }).source;
    const writings = (sent.urlWritingsV1 ?? []) as ReadonlyArray<{ readonly writing: string; readonly inPlaceOf: string }>;
    assert.equal(writings.length, 1, 'the enqueue\'s body: the writing\'s pair');
    const tagged = new Set((sent.entityAnchors as readonly string[]).map((anchor) => anchor.slice(-17, -1)));
    assert.ok(writings.every((p) => tagged.has(p.writing) && tagged.has(p.inPlaceOf)), 'two identities the page\'s anchors tag');
    const [held] = await world.h.scratch.sql<Array<{ request: { readonly source: Record<string, unknown> } }>>`
        SELECT request FROM core.ingest_jobs WHERE job_id = ${(signed.body as { jobId: string }).jobId} AND state = 'held'`;
    assert.deepEqual(held?.request.source.urlWritingsV1, writings, 'the held job, as the body carried it');
    const plain = await ingest(world, bearer, { memoryId: newMemoryId(), content: 'Avery Quill signed again.' });
    assert.equal(plain.status, 202, plain.text);
    assert.ok(!Object.hasOwn((bodies[1] as { readonly source: object }).source, 'urlWritingsV1'), 'no writing, no member');
});

test('@lesson a page\'s document at the edge: the admission names the page the payload\'s provenance names, and answers the document\'s session where the core holds the document -- the row\'s id, the mark the admission read, `last` on its version\'s last page --, which the masking reads; a session of no grammar is the channel\'s failure, nothing written; a write of no page names none', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const sourceDoc = 'pdf_5e55105e55105e53';
    const version = '5e551055'.repeat(4);
    const seen: Array<{ readonly page: unknown; readonly session: unknown }> = [];
    const watching = (change: (answer: EdgeAdmitAnswer) => EdgeAdmitAnswer = (answer) => answer) => {
        world.hooks.afterAdmit = (answer, request) => {
            seen.push({ page: request.page, session: answer.ok ? answer.value.session : undefined });
            return answer.ok ? { ok: true, value: change(answer.value) } : answer;
        };
    };
    const page = (n: number) => ({ memoryId: newMemoryId(), content: `TEST page ${n} of two.`, provenance: { sourceDoc, pageNumber: String(n), docType: 'pdf', pages: '1-2', version } });
    watching();
    assert.equal((await ingest(world, bearer, page(1))).status, 202);
    const [row] = await world.h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.documents WHERE source_doc = ${sourceDoc}`;
    assert.deepEqual(seen.shift(), { page: { sourceDoc, pageNumber: 1, version }, session: undefined }, 'the first page: no document yet, masked alone');
    // An answer whose session is of no grammar: the masker's reader refuses it, the channel failing, and nothing is enqueued.
    watching((answer) => ({ ...answer, session: { ...answer.session!, id: 'not-a-session' } }));
    const before = await jobs(world);
    assert.equal((await ingest(world, bearer, page(2))).status, 503);
    assert.equal(await jobs(world), before, 'nothing written');
    seen.length = 0;
    watching();
    assert.equal((await ingest(world, bearer, page(2))).status, 202);
    assert.deepEqual(seen.shift(), { page: { sourceDoc, pageNumber: 2, version }, session: { id: row?.session_id, erasureMark: 0, last: true } });
    assert.equal((await ingest(world, bearer, { memoryId: newMemoryId(), content: 'TEST a write of no page.' })).status, 202);
    assert.deepEqual(seen.shift(), { page: undefined, session: undefined }, 'no page, no session');
});
