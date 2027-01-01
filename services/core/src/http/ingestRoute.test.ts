// POST /v1/ingest, the masked form, through the whole binding, over a live Postgres: the boundary on mTLS, the masker's service
// identity read before anything else, the edge's admission's ticket verified before the body (the admission read the
// credential and decided the write gate, edgeRoutes.ts), the claim, the namespace, the job and its wake-up in ONE statement, and the 202
// -- every statement a request sends counted as the server logs it, and what each refusal sends: nothing before the one statement, and no
// job after a refusal.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { connect as connectTls } from 'node:tls';
import { decideSpaceWrite } from '../../../../packages/kernel-authorization/src/index.ts';
import { SURFACE, problemOf } from '../../../../packages/surface/src/index.ts';
import { STATEMENT_POLICY, connectDatabase } from '../../../../packages/db/src/index.ts';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { MAX_DICTIONARY_PIECES, type SealedMaterial } from '../ingest/contract.ts';
import { embeddingDouble } from '../embedding/testing/transport.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../ingest/document/testing/stageAnswers.ts';
import { INGEST_JOBS_CHANNEL } from '../repositories/ingestJobs.ts';
import { blobUnder, firstStageOf, namespaceOf, sealedFor, stagesMasker } from '../repositories/testing/maskedJob.ts';
import { maintenanceUrl } from '../repositories/testing/scratchDatabase.ts';
import { sourceFingerprint } from '../repositories/testing/sourceFingerprint.ts';
import { createIngestWorker, type JobEnded } from '../worker/ingestWorker.ts';
import { ticketKeyOf } from './admissionTicket.ts';
import { answeredWrite } from './ingestRoute.ts';
import { DEADLINE_GRACE_MS } from './server.ts';
import { refusal, rows, startHarness, testTicket, type Harness } from './testing/harness.ts';
import { type ChatCallOptions } from '../../../../packages/model-client/src/index.ts';
import { providerDouble, type Outcome, CACHE_ON_NO_FAST, TEST_LINEUP, type Attempt } from '../../../../packages/model-client/src/testing/transport.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';

/** A test that waits on the server fails, rather than hangs, when the wait never ends; its harness closes with it. */
const WAITS = { timeout: 20_000 };

const PERSON = '[PERSON_0123456789abcdef]';

let h: Harness;
let decided = 0;
let incarnation = '';

before(async () => {
    h = await startHarness({ decideWrite: (facts, request) => { decided += 1; return decideSpaceWrite(facts, request); } });
    const w = rows(h);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.space('prj', 'rekeying');
    await w.space('prj', 'epoch-three');
    await w.member('prj', 'default', 'member');
    await w.member('prj', 'rekeying', 'member');
    await w.member('prj', 'epoch-three', 'member');
    await w.user('outsider');
    await w.project('prj-suspended', 'owner', 'suspended');
    await w.space('prj-suspended', 'default');
    await w.project('prj-frozen', 'owner');
    await w.space('prj-frozen', 'default');
    await h.scratch.sql`UPDATE core.projects SET state = 'frozen' WHERE project_id = 'prj-frozen'`;
    await h.scratch.sql`UPDATE core.clusters SET state = 'rekeying', current_epoch = 2 WHERE project_id = 'prj' AND cluster_id = 'rekeying'`;
    await h.scratch.sql`UPDATE core.clusters SET current_epoch = 3 WHERE project_id = 'prj' AND cluster_id = 'epoch-three'`;
    [{ incarnation_id: incarnation }] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = 'prj'`;
});
after(async () => { await h?.close(); });

/** The statements the server logged, the driver's own read of the array types aside (once a connection). */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

const isJobAndWakeUp = (text: string) => /insert into core\.ingest_jobs/i.test(text) && /pg_notify/.test(text);

let nextMemory = 1;
const memoryId = () => (nextMemory++).toString(16).padStart(32, '0');

/** A masked ingest's body, as the masker hands it: the request, and what it sealed; its F of its own unless the suite says. */
function body(patch: Record<string, unknown> = {}, sealed: Partial<SealedMaterial> = {}) {
    const source = { type: 'text', content: `Met ${PERSON} yesterday.`, memoryId: memoryId(), entityAnchors: [PERSON] as unknown as string[], epoch: 0, ...patch };
    const anchors = (source.entityAnchors as unknown[]).filter((anchor): anchor is string => typeof anchor === 'string');
    return { source, sealed: sealedFor(anchors, { epoch: Number(source.epoch), fingerprint: randomBytes(32).toString('hex'), ...sealed }) };
}

/** A key of the client's for one operation: a new one for each request the suite makes, unless a test asks again. */
const freshKey = () => randomUUID();

/** The operation's key a ticket case's ticket names, unless a case says otherwise. */
const CASE_KEY = randomUUID();

/** A ticket of the harness's key for the member, the case's key and the default scope, its members over those given. */
const ticket = (over: {
    readonly spaceId?: string; readonly projectId?: string; readonly idempotencyKey?: string; readonly exp?: number;
    readonly replaces?: { readonly document: string; readonly space: string | null };
} = {}) => h.ticketFor({
    subject: 'member', projectId: over.projectId ?? 'prj', spaceId: over.spaceId ?? 'default', idempotencyKey: over.idempotencyKey ?? CASE_KEY,
    ...(over.projectId === undefined ? {} : { incarnationId: incarnation }), ...(over.exp === undefined ? {} : { exp: over.exp }), ...(over.replaces === undefined ? {} : { replaces: over.replaces }),
});

/** A ticket of the same claims under another key: its MAC is no core's. */
const forged = () => testTicket({ subject: 'member', projectId: 'prj', spaceId: 'default', idempotencyKey: CASE_KEY, incarnationId: incarnation, nowMs: h.clock.now(), key: ticketKeyOf(Buffer.alloc(32, 7)) });

/** A ticket of the core's key whose payload names another subject, its MAC the first one's. */
function changedPayload(): string {
    const [form, payload, mac] = testTicket({ subject: 'member', projectId: 'prj', spaceId: 'default', idempotencyKey: CASE_KEY, incarnationId: incarnation, nowMs: h.clock.now() }).split('.');
    const claims = JSON.parse(Buffer.from(payload as string, 'base64url').toString('utf8')) as Record<string, unknown>;
    return [form, Buffer.from(JSON.stringify({ ...claims, sub: 'owner' })).toString('base64url'), mac].join('.');
}

/**
 * A request's headers on harness `on`: the scope, and the edge's admission's ticket for the subject named, minted for the scope and the
 * operation's key given as `idempotency-key` -- a key of its own unless given --, as internalEdgeAdmit mints one (none for null). The
 * request carries no key: the ticket names it by its SHA-256. A header given null is not sent.
 */
async function headersOf(on: Harness, subject: string | null, extra: Record<string, string | null> = {}, replaces?: { readonly document: string; readonly space: string | null }): Promise<Record<string, string>> {
    const { 'idempotency-key': key, ...headers } = extra;
    const sent = Object.fromEntries(Object.entries({ 'x-memory-project-id': 'prj', 'x-memory-cluster-id': 'default', ...headers })
        .filter((entry): entry is [string, string] => entry[1] !== null));
    if (subject === null) return sent;
    const ticket = await on.ticketFor({
        subject, projectId: sent['x-memory-project-id'] ?? 'prj', spaceId: sent['x-memory-cluster-id'] ?? 'default', idempotencyKey: key ?? freshKey(),
        // Another project, which no admission would mint for: its claims invented, the project's incarnation and mark among them.
        ...(sent['x-memory-project-id'] === 'prj' ? {} : { incarnationId: '00000000-0000-4000-8000-000000000000', erasureMark: 0 }), ...(replaces === undefined ? {} : { replaces }),
    });
    return { [ADMISSION_TICKET_HEADER]: ticket, ...sent };
}

/** The route as the masker calls it: on mTLS, under its service identity. */
const masker = SERVICE_IDENTITY.masker;

async function ingest(subject: string | null, init: {
    readonly headers?: Record<string, string | null>; readonly body?: unknown; readonly service?: string | null;
    /** The memory the ticket names as replaced and the Space its admission's gate admitted, as the admission's statement decides them. */
    readonly replaces?: { readonly document: string; readonly space: string | null };
} = {}) {
    h.log.clear();
    const before = decided;
    const jobsBefore = await jobCount();
    const onService = init.service === undefined ? masker : init.service;
    const reply = await h.request('POST', '/v1/ingest', {
        ...(onService === null ? {} : { service: onService }), headers: await headersOf(h, subject, init.headers, init.replaces), body: init.body === undefined ? body() : init.body,
    });
    const sent = statements();
    return { ...reply, statements: sent, decisions: decided - before, jobs: (await jobCount()) - jobsBefore, outcome: h.answered.at(-1)?.outcome };
}

/**
 * The 202 the declaration says this route answers (packages/surface/src/operations/content.ts, internalIngestMasked): the
 * schema of its body, JobAccepted, and its headers, as the declaration holds them.
 */
const DECLARED_202 = (() => {
    const response = SURFACE.operations.find((o) => o.operationId === 'internalIngestMasked')?.responses['202'];
    assert.ok(response !== undefined && !('$ref' in response) && response.content !== undefined, 'the declared 202');
    const body = response.content['application/json'].schema;
    // Its members, every form's: a 202 names the document and the version both or neither.
    const forms = (body as unknown as { readonly options?: ReadonlyArray<{ readonly shape?: Readonly<Record<string, unknown>> }> }).options ?? [];
    assert.ok(forms.length > 0 && forms.every((form) => form.shape !== undefined), 'JobAccepted declares its members');
    // Its headers, each written there or the components' it points to.
    const headers = Object.fromEntries(Object.entries(response.headers ?? {}).map(([name, header]) => [name, '$ref' in header ? SURFACE.components.headers[header.$ref.split('/').at(-1)!]! : header]));
    return { body, members: [...new Set(forms.flatMap((form) => Object.keys(form.shape!)))], headers };
})();

/**
 * A 202 held to the declared one: its body validates against the declared JobAccepted and answers its members alone --
 * `status: 'Accepted'` among them, declared as its constant --; and its Location, which the declaration names, and each header it
 * names valid against its schema.
 */
function assertDeclared202(reply: { readonly status: number; readonly headers: Headers; readonly body: unknown }): void {
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const parsed = DECLARED_202.body.safeParse(reply.body);
    assert.ok(parsed.success, `the 202's body against the declared JobAccepted: ${JSON.stringify(parsed.error?.issues)}`);
    assert.deepEqual(Object.keys(reply.body as object).filter((name) => !DECLARED_202.members.includes(name)), [], 'no member beyond the declared ones');
    assert.ok(DECLARED_202.members.includes('status'), 'the declared 202 names its status');
    assert.ok('Location' in DECLARED_202.headers, 'the declared 202 names the Location the route answers');
    for (const [name, header] of Object.entries(DECLARED_202.headers)) {
        const value = reply.headers.get(name);
        assert.ok(value !== null && header.schema.safeParse(value).success, `the declared header ${name}: ${String(value)}`);
    }
}

/** The 202 of an operation asked again: the first answer's job, `repeated`, and the job's state now. */
const askedAgain = (first: { readonly body: unknown }, state = 'queued') => ({ ...(first.body as object), state, repeated: true });

/**
 * The clients' writes' jobs: each write's page, held for its version's stages (the ingest by document's receipt), beside which a write
 * that completes its version -- a write of no source, a version of its document of one page, completes its own at once -- enqueues its
 * first stage, a job of its own, which the suite's own tests count.
 */
async function jobCount(): Promise<number> {
    const [{ n }] = await h.scratch.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'page'`;
    return n;
}

// ------------------------------------------------------------------------------------------------- an admitted ingest

test('a member\'s ingest, the masker\'s, under the admission\'s ticket: 202 with a job id that names no subject; one statement, the claim, the job and its wake-up; no decision of the gate, the admission\'s', WAITS, async (t) => {
    let notified = 0;
    let marked = false;
    const listening = await h.scratch.sql.listen(INGEST_JOBS_CHANNEL, (payload) => {
        if (payload === 'the suite\'s marker') marked = true;
        else notified += 1;
    });
    t.after(() => listening.unlisten());
    const verifiedBefore = h.idp.verifyCalls();
    const fetchedBefore = h.idp.keySetFetches();
    const sent = body();
    const reply = await ingest('member', { body: sent });
    assertDeclared202(reply);
    const { status, jobId, state, repeated } = reply.body as { status: string; jobId: string; state: string; repeated: boolean };
    assert.deepEqual([status, state, repeated], ['Accepted', 'queued', false]);
    assert.match(jobId, /^job_[a-f0-9]{32}$/);
    assert.equal(reply.headers.get('location'), `/v1/projects/prj/jobs/${jobId}`, 'Location, the job\'s state\'s route');
    assert.ok(!jobId.includes('member'), 'the job id names no subject');
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    assert.ok(isJobAndWakeUp(reply.statements[0]), `the one statement writes the job and its wake-up: ${reply.statements[0]}`);
    assert.ok(!/"authentication_sessions"|"project_admins"|"cluster_members"/.test(reply.statements[0]), 'no second verification of the credential, no write facts read again');
    assert.equal(reply.decisions, 0, 'no decision of the write gate: the admission decided it');
    assert.equal(h.idp.verifyCalls() - verifiedBefore, 0, 'no verification by the identity provider');
    assert.equal(h.idp.keySetFetches() - fetchedBefore, 0, 'no fetch of its key set');
    const [job] = await h.scratch.sql<Array<{ project_id: string; cluster_id: string; memory_id: string; actor_kind: string; actor_id: string; key_id: string | null;
        owner_kind: string; owner_id: string; project_incarnation_id: string; request: unknown; state: string; attempts: number; available_at: Date;
        enqueued_at: Date; request_fingerprint: string; tier3_ns: string; type_map: unknown; sealed: unknown; kind: string; document_id: string;
        document_version: number; page_number: number; erasure_mark: string }>>`SELECT * FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    assert.deepEqual([job.project_id, job.cluster_id, job.memory_id, job.actor_kind, job.actor_id, job.key_id, job.owner_kind, job.owner_id, job.state, job.attempts],
        ['prj', 'default', sent.source.memoryId, 'subject', 'member', null, 'subject', 'member', 'held', 0], 'the ticket\'s subject, its actor and its namespace; held for its version\'s stages, answered queued');
    // A write of no source: a version of its memory's document of one page, complete at once, its first stage enqueued beside it.
    const stages = await h.scratch.sql<Array<{ document_id: string; document_version: number; state: string; actor_id: string }>>`
        SELECT document_id, document_version, state, actor_id FROM core.ingest_jobs WHERE kind = 'stage' AND document_id = ${job.document_id}`;
    assert.deepEqual([job.kind, job.document_version, job.page_number, job.erasure_mark, stages.map((st) => [st.document_version, st.state, st.actor_id])],
        ['page', 1, 1, '0', [[1, 'queued', 'member']]], 'a page of its document\'s first version, the mark the ticket carried, and the version\'s first stage');
    assert.equal(job.project_incarnation_id, incarnation, 'the incarnation the admission read the project under, the ticket\'s');
    assert.deepEqual(job.request, { source: sent.source }, 'the request, as the admission parsed it, with none of what was sealed beside it');
    assert.equal(job.request_fingerprint, sent.sealed.fingerprint, 'F, the masker\'s');
    assert.equal(job.tier3_ns, sent.sealed.namespace, 'the namespace reserved for the job');
    assert.deepEqual(job.type_map, { [PERSON.slice('[PERSON_'.length, -1)]: 'PERSON' }, 'the map of the types the claim came to');
    assert.deepEqual(job.sealed, { epoch: 0, dictionary: sent.sealed.dictionary, values: sent.sealed.values, redactedLarge: 0 }, 'what was sealed, for the commit');
    assert.equal(job.available_at.getTime(), h.clock.now(), 'available from its admission, on the binding\'s clock');
    assert.ok(job.enqueued_at instanceof Date, 'its arrival, on the server\'s clock, which orders its family');
    // Notifications reach a session in the order their transactions committed: the suite's own, sent after the job's
    // statement committed, is read after the job's.
    await h.scratch.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, 'the suite''s marker')`;
    while (!marked) {
        if (t.signal.aborted) throw new Error('the suite\'s own notification never came');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(notified, 1, 'the queue\'s channel notified once, by the version\'s first stage: the held page notifies nothing');
});

// ------------------------------------------------------------------------------------------------- refused before any statement

test('a request refused for its peer, its headers or its body sends nothing to the database and enqueues nothing', WAITS, async () => {
    // A gbc/1 blob's version and epoch, its length the case's: a number and not the constant it would follow.
    const blobOf = (bytes: number) => { const blob = Buffer.alloc(bytes, 0xab); blob[0] = 1; blob.writeUInt32BE(0, 1); return blob.toString('base64url'); };
    const valued = (bytes: number) => ({ values: sealedFor([PERSON]).values.map(({ id }) => ({ id, blob: blobOf(bytes) })) });
    const cases: Array<[string, Awaited<ReturnType<typeof ingest>>, number, string, string]> = [
        // The masked form's permission and its refusal: the masker's alone, on the authenticated channel -- a refusal of the
        // channel, decided from the request alone, its code its own (answers.ts, channelRefused).
        ['no service identity, on the listener with no TLS', await ingest('member', { service: null }), 401, 'channel_refused', 'no_service_identity'],
        ['the core\'s own identity', await ingest('member', { service: SERVICE_IDENTITY.core }), 401, 'channel_refused', 'no_service_identity'],
        ['a service of another name', await ingest('member', { service: 'genesysbrain-masker.another' }), 401, 'channel_refused', 'no_service_identity'],
        ['no project', await ingest('member', { headers: { 'x-memory-project-id': '' } }), 400, 'invalid_request', 'no_project'],
        ['no Space', await ingest('member', { headers: { 'x-memory-cluster-id': '' } }), 400, 'invalid_request', 'no_scope'],
        ['a list of Spaces', await ingest('member', { headers: { 'x-memory-cluster-id': '', 'x-memory-cluster-ids': 'default' } }), 400, 'invalid_request', 'one_space_a_write'],
        ['both headers', await ingest('member', { headers: { 'x-memory-cluster-ids': 'default,rekeying' } }), 400, 'invalid_request', 'one_space_a_write'],
        // The admission's ticket (admissionTicket.ts): none, not the core's MAC, past its end, or another write's -- another Space, another
        // project --, each 401 before the body, the channel's own code, nothing of the request read further.
        ['no ticket', await ingest(null), 401, 'channel_refused', 'no_ticket'],
        ['a ticket of another key\'s MAC', await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: forged() } }), 401, 'channel_refused', 'ticket_forged'],
        ['a ticket whose payload was changed', await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: changedPayload() } }), 401, 'channel_refused', 'ticket_forged'],
        ['a ticket past its end', await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: await ticket({ exp: Math.floor(h.clock.now() / 1000) }) } }), 401, 'channel_refused', 'ticket_expired'],
        ['a ticket of another Space', await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: await ticket({ spaceId: 'rekeying' }) } }), 401, 'channel_refused', 'ticket_scope'],
        ['a ticket of another project', await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: await ticket({ projectId: 'prj-frozen' }) } }), 401, 'channel_refused', 'ticket_scope'],
        // The memory its admission named as replaced (admissionTicket.ts, `rd`), of no form, a ticket no core mints; and the masked request's
        // held to it, another, one where it names none, or none where it names one, the masker's request no admission decided.
        ['a ticket naming a replacement of no form', await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: await ticket({ replaces: { document: `mem_${'1'.repeat(32)}`, space: null } }) } }),
            401, 'channel_refused', 'ticket_forged'],
        ['a masked replacement its ticket names not', await ingest('member', { body: { ...body(), replaces: { document: `doc_${'1'.repeat(32)}`, because: 'changed' } } }), 400, 'invalid_request', 'replaces_mismatch'],
        ['a masked replacement other than its ticket\'s', await ingest('member', { body: { ...body(), replaces: { document: `doc_${'1'.repeat(32)}`, because: 'changed' } },
            replaces: { document: `doc_${'2'.repeat(32)}`, space: null } }), 400, 'invalid_request', 'replaces_mismatch'],
        ['no masked replacement where its ticket names one', await ingest('member', { replaces: { document: `doc_${'2'.repeat(32)}`, space: null } }), 400, 'invalid_request', 'replaces_mismatch'],
        ['a body the contract refuses', await ingest('member', { body: { ...body(), source: { type: 'text', content: '' } } }), 400, 'invalid_request', 'invalid_request'],
        ['a field the contract refuses by name', await ingest('member', { body: { ...body(), userContext: 'x' } }), 400, 'invalid_request', 'unsupported_field'],
        ['anchors past their bound', await ingest('member', { body: body({ entityAnchors: Array.from({ length: 513 }, () => PERSON) }) }), 400, 'invalid_request', 'invalid_request'],
        // And an entity anchor past its 256 characters.
        ['an anchor past its length', await ingest('member', { body: body({ entityAnchors: [PERSON, `[ORG_${'a'.repeat(251)}]`] }) }), 400, 'invalid_request', 'invalid_request'],
        ['nothing sealed', await ingest('member', { body: { source: body().source } }), 400, 'invalid_request', 'invalid_request'],
        ['a field the contract does not take', await ingest('member', { body: body({ payloadEncryption: 'AQID' }) }), 400, 'invalid_request', 'invalid_request'],
        // The dictionary's bounds: a piece past the most a dictionary takes, a piece past its cap and one of no
        // content, before the job; and a value of another length than 1,059 bytes, its slot and the fixed ones, the one length the store holds.
        ['a piece past the most of a dictionary', await ingest('member', { body: body({}, { dictionary: Array.from({ length: MAX_DICTIONARY_PIECES + 1 }, () => Buffer.from(blobUnder(0)).toString('base64url')) }) }), 400, 'invalid_request', 'invalid_request'],
        ['a piece past its cap', await ingest('member', { body: body({}, { dictionary: [blobOf(18_001)] }) }), 400, 'invalid_request', 'invalid_request'],
        ['a piece of no content', await ingest('member', { body: body({}, { dictionary: [blobOf(33)] }) }), 400, 'invalid_request', 'invalid_request'],
        ['a value short of its width', await ingest('member', { body: body({}, valued(1_058)) }), 400, 'invalid_request', 'invalid_request'],
        ['a value past its width', await ingest('member', { body: body({}, valued(1_060)) }), 400, 'invalid_request', 'invalid_request'],
        ['a request naming an epoch its ciphertexts are not of', await ingest('member', { body: { ...body(), sealed: sealedFor([PERSON], { epoch: 1 }) } }), 400, 'invalid_request', 'invalid_request'],
        ['an anchor of no identity the masker proposes', await ingest('member', { body: { ...body(), sealed: sealedFor([]) } }), 400, 'invalid_request', 'invalid_request'],
        ['an identity with no value', await ingest('member', { body: body({}, { values: [] }) }), 400, 'invalid_request', 'invalid_request'],
        ['a value of no identity', await ingest('member', { body: body({}, { values: [...sealedFor([PERSON]).values, { id: 'f'.repeat(16), blob: Buffer.from(blobUnder(0)).toString('base64url') }] }) }), 400, 'invalid_request', 'invalid_request'],
        // A memory id of the reserved form, the one the core mints a family's other rows in: a
        // raw request, which no client of ours sends, refused by the route itself, at the form's first id and its last; and one of no grammar.
        ['a memory id of the reserved form, its first id', await ingest('member', { body: body({ memoryId: `8${'0'.repeat(31)}` }) }), 400, 'memory_id_reserved', 'memory_id_reserved'],
        ['a memory id of the reserved form, its last id', await ingest('member', { body: body({ memoryId: 'f'.repeat(32) }) }), 400, 'memory_id_reserved', 'memory_id_reserved'],
        ['a memory id of no grammar, upper case', await ingest('member', { body: body({ memoryId: `0${'A'.repeat(31)}` }) }), 400, 'invalid_request', 'invalid_request'],
    ];
    for (const [what, reply, status, code, why] of cases) {
        assert.equal(reply.status, status, `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal((reply.body as { code: string }).code, code, what);
        assert.equal(reply.outcome?.refusal ?? reply.outcome?.reason, why, what);
        assert.deepEqual(reply.statements, [], `${what}: no statement`);
        assert.equal(reply.decisions, 0, `${what}: no decision`);
        assert.equal(reply.jobs, 0, `${what}: no job`);
    }
    // The positive control of the tickets' cases: the case's own ticket, for its key and its scope, enqueues the job.
    const honest = await ingest('member', { headers: { [ADMISSION_TICKET_HEADER]: await ticket() } });
    assertDeclared202(honest);
    assert.deepEqual([honest.statements.length, honest.jobs], [1, 1], 'one statement, one job');
});

test('a memory id of a client\'s form is the route\'s at both its edges, its first digit 0 and 7: a 202 with its job, where 8 is refused above', WAITS, async () => {
    for (const memoryId of ['0'.repeat(32), `7${'f'.repeat(31)}`]) {
        const reply = await ingest('member', { body: body({ memoryId }) });
        assertDeclared202(reply);
        const [job] = await h.scratch.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.ingest_jobs WHERE job_id = ${(reply.body as { jobId: string }).jobId}`;
        assert.equal(job?.memory_id, memoryId, 'the job under the id it was sent with');
    }
});

test('what the request alone decides comes before its key: under a key that names a job, another request whose memory id is of the reserved form is refused by its form, 400 memory_id_reserved, before any statement; one of a client\'s form by its key, 422 idempotency_key_reused', WAITS, async () => {
    const key = freshKey();
    const first = await ingest('member', { headers: { 'idempotency-key': key } });
    assertDeclared202(first);
    const reserved = await ingest('member', { headers: { 'idempotency-key': key }, body: body({ memoryId: `8${'0'.repeat(31)}` }) });
    assert.deepEqual([reserved.status, (reserved.body as { code: string }).code, reserved.outcome?.refusal], [400, 'memory_id_reserved', 'memory_id_reserved'], JSON.stringify(reserved.body));
    assert.deepEqual(reserved.statements, [], 'no statement: the form is the request\'s own, read before the key\'s job');
    assert.equal(reserved.jobs, 0);
    const another = await ingest('member', { headers: { 'idempotency-key': key } });
    assert.deepEqual([another.status, (another.body as { code: string }).code], [422, 'idempotency_key_reused'], JSON.stringify(another.body));
    assert.equal(another.jobs, 0);
});

test('the most pieces of 18,000 bytes a dictionary takes are one the route takes, and so is one whose last piece holds one byte of content, as a cut may leave it; each value at its 1,059 bytes; a piece more, a piece past 18,000 or of no content, and a value of another width refused above', WAITS, async () => {
    const piece = (bytes: number) => { const blob = Buffer.alloc(bytes, 0xab); blob[0] = 1; blob.writeUInt32BE(0, 1); return blob.toString('base64url'); };
    for (const dictionary of [Array.from({ length: MAX_DICTIONARY_PIECES }, () => piece(18_000)), [piece(18_000), piece(34)]]) {
        const reply = await ingest('member', { body: body({}, { dictionary, values: sealedFor([PERSON]).values.map(({ id }) => ({ id, blob: piece(1_059) })) }) });
        assert.equal(reply.status, 202, `${dictionary.length} pieces: ${JSON.stringify(reply.body)}`);
    }
});

test('a certificate of another authority, or none, never reaches the route: the handshake ends it', WAITS, async () => {
    const { hostname, port } = new URL(h.service.url);
    const attempt = (identity: { readonly key?: string; readonly cert?: string }) => new Promise<string>((resolve) => {
        const socket = connectTls({ host: hostname, port: Number(port), ...identity, ca: h.authority.ca, minVersion: 'TLSv1.3', servername: SERVICE_IDENTITY.core, checkServerIdentity: () => undefined });
        let answered = '';
        socket.on('secureConnect', () => socket.write('POST /v1/ingest HTTP/1.1\r\nhost: x\r\nconnection: close\r\ncontent-length: 0\r\n\r\n'));
        socket.on('data', (chunk: Buffer) => { answered += chunk.toString('latin1'); });
        socket.on('error', () => resolve('refused'));
        socket.on('close', () => resolve(answered === '' ? 'refused' : answered.split('\r\n')[0]!));
    });
    h.log.clear();
    const before = h.answered.length;
    assert.equal(await attempt(testAuthority('TEST another CA').issue(masker)), 'refused', 'the masker\'s name under another CA');
    assert.equal(await attempt({}), 'refused', 'no certificate');
    assert.equal(h.answered.length, before, 'no answer of the boundary\'s: no request reached it');
    assert.deepEqual(statements(), []);
    // The positive control, on the same listener: the masker's own certificate reaches the route.
    assert.match(await attempt(h.authority.issue(masker)), / 400 /, 'its request refused by the route, with no scope');
});

// @lesson -- red with the operation's key read from a header of the edge's (services/core/src/http/ingestRoute.ts, headed): the edge sent the
// key itself to the core, where the ticket names it by its SHA-256 alone.
test('@lesson the route reads no Idempotency-Key, the operation\'s key the ticket\'s SHA-256 alone: a header beside it naming another key is no word; the job the ticket\'s key names', WAITS, async () => {
    const key = freshKey();
    const reply = await h.request('POST', '/v1/ingest', {
        service: masker, body: body(),
        headers: { [ADMISSION_TICKET_HEADER]: await ticket({ idempotencyKey: key }), 'x-memory-project-id': 'prj', 'x-memory-cluster-id': 'default', 'idempotency-key': freshKey() },
    });
    assertDeclared202(reply);
    const [job] = await h.scratch.sql<Array<{ digest: string }>>`SELECT idempotency_key_digest AS digest FROM core.ingest_jobs WHERE job_id = ${(reply.body as { jobId: string }).jobId}`;
    assert.equal(job?.digest, createHash('sha256').update(key, 'utf8').digest('hex'), 'the ticket\'s key');
});

test('a body\'s list past its bound is refused before the schema reads it, and a refusal names its first issues, cut: no statement either way', WAITS, async () => {
    const anchors = `[${Array.from({ length: 5_000 }, () => '"x"').join(',')}]`;
    const raw = `{"source":{"type":"text","content":"c","memoryId":"${'a'.repeat(32)}","entityAnchors":${anchors}}}`;
    h.log.clear();
    const reply = await h.request('POST', '/v1/ingest', { service: masker, headers: { ...await headersOf(h, 'member'), 'content-type': 'application/json' }, rawBody: raw });
    assert.equal(reply.status, 400);
    assert.deepEqual(reply.body, refusal('invalid_request', { issues: [{ path: '/source/entityAnchors', code: 'too_big', message: 'a list of at most 512 entries' }] }));
    assert.deepEqual(statements(), []);
    const wrong = await ingest('member', { body: body({ entityAnchors: Array.from({ length: 512 }, (_, i) => `wrong ${i}`) }) });
    assert.equal(wrong.status, 400);
    const issues = (wrong.body as { issues: unknown[] }).issues;
    assert.ok(issues.length <= 16 && Buffer.byteLength(JSON.stringify(issues)) <= 2_048, `the issues cut: ${issues.length}`);
    assert.deepEqual(wrong.statements, []);
});

// ------------------------------------------------------------------------------------------------- refused by the statement

test('a rotation since the admission is the one statement\'s refusal, 409 stale_epoch with the Space\'s epoch, nothing enqueued; the epoch the Space is at admitted (the gate\'s refusals are the admission\'s, edgeRoutes.test.ts)', WAITS, async () => {
    const past = await ingest('member', { headers: { 'x-memory-cluster-id': 'epoch-three' }, body: body({ epoch: 2 }) });
    assert.equal(past.status, 409, JSON.stringify(past.body));
    assert.deepEqual(past.body, refusal('stale_epoch', { currentEpoch: 3, state: 'active' }));
    assert.equal(past.statements.length, 1, past.statements.join('\n'));
    assert.deepEqual([past.decisions, past.jobs], [0, 0], 'no decision, no job');
    const current = await ingest('member', { headers: { 'x-memory-cluster-id': 'epoch-three' }, body: body({ epoch: 3 }) });
    assert.equal(current.status, 202, JSON.stringify(current.body));
});

test('a client\'s end-user header is no word on this route: the subject is the admission\'s ticket\'s', WAITS, async () => {
    const reply = await ingest('member', { headers: { 'x-end-user-id': 'owner' } });
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    assert.equal(reply.jobs, 1);
    const [job] = await h.scratch.sql<Array<{ actor_id: string; owner_id: string }>>`SELECT actor_id, owner_id FROM core.ingest_jobs WHERE job_id = ${(reply.body as { jobId: string }).jobId}`;
    assert.deepEqual([job.actor_id, job.owner_id], ['member', 'member']);
});

test('a Space deleted between the admission and the job is 404 space_not_found, its FOR SHARE reading no row: no job, the refusal in the outcome', WAITS, async (t: TestContext) => {
    const held = await startHarness({ relay: { holding: 'cancel', holdingText: 'INSERT INTO core.ingest_jobs' } });
    t.after(async () => {
        held.relay!.release();
        await held.close();
    });
    const w = rows(held);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    held.relay!.hold(true);
    const answered = held.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(held, 'owner'), body: body() });
    // The admission admitted the write, its ticket here; the job's statement is held on its way. The Space goes.
    await held.relay!.nextHeld();
    await held.scratch.sql`DELETE FROM core.clusters WHERE project_id = 'prj' AND cluster_id = 'default'`;
    held.relay!.hold(false);
    held.relay!.release();
    const reply = await answered;
    assert.equal(reply.status, 404, JSON.stringify(reply.body));
    assert.deepEqual(reply.body, refusal('space_not_found'));
    assert.deepEqual(held.answered.at(-1)?.outcome, { refusal: 'space_not_found' });
    const [{ n }] = await held.scratch.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM core.ingest_jobs`;
    assert.equal(n, 0, 'no job');
});

test('the round trips of an admitted ingest: the one statement, two as it runs unprepared, the central logger\'s line adding none', WAITS, async (t: TestContext) => {
    const counted = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => counted.close());
    const w = rows(counted);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.member('prj', 'default', 'member');
    // A first request opens the connections the pool keeps; the one after is counted on them.
    assert.equal((await counted.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(counted, 'member'), body: body() })).status, 202);
    const headers = await headersOf(counted, 'member');
    counted.log.clear();
    const before = counted.relay!.counts();
    const lines = counted.lines.length;
    const reply = await counted.request('POST', '/v1/ingest', { service: masker, headers, body: body() });
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const after = counted.relay!.counts();
    assert.equal(after.connections - before.connections, 0, 'no connection opened');
    assert.equal(after.roundTrips - before.roundTrips, 2, 'one statement with parameters, two round trips');
    // The edge's actor in that one statement, the logout's epoch's cost (repositories/logoutEpoch.ts): the subject's lock, shared, once,
    // then the subject's logout epoch's row FOR SHARE, the one row lock it adds -- no other lock of either.
    const [statement = ''] = counted.log.statements();
    assert.match(statement, /^with actor as \(select [\s\S]* from \(select pg_catalog\.pg_advisory_xact_lock_shared\(pg_catalog\.hashtextextended\(\$\d+, 0\)\)\) as subject_lock, core\.logout_epochs e\s+where e\.subject = \$\d+ and e\.epoch <= \$\d+::pg_catalog\.int8 for share of e\)/i,
        'the subject\'s lock, then the epoch\'s row');
    assert.deepEqual([statement.match(/pg_advisory_xact_lock/g)?.length, statement.match(/logout_epochs/g)?.length, statement.match(/for share of e\b/gi)?.length], [1, 1, 1]);
    // The count is of a request whose line was written, the pool's state on it: the logger was there, and sent nothing.
    assert.deepEqual(counted.lines.slice(lines).map((line) => [line.message, line.status, Object.keys(line.pool as object)]),
        [['http_answered', 202, ['held', 'idle', 'waiting', 'letGo']]]);
});

// ------------------------------------------------------------------------------------------------- the whole path

/** A version's records as a section's call answers them: one event for each name given, on its first passage (stageAnswers.ts). */
const recordsOf = (...names: readonly string[]): Outcome => ({ text: JSON.stringify({
    records: names.map((name) => ({ ...STAGE_RECORD, fields: { ...STAGE_RECORD.fields, name }, statement: `${name} took place.` })), passages: [],
}) });

/** The one record a version's section is answered unless a test says otherwise. */
const ONE_RECORD = (): Outcome => recordsOf('the meeting');

/**
 * A worker on the harness's database, a write's version run through its three stages (the ingest by document): its models the
 * suites' answers for a brief and a schema step, each section's records answered with `records` -- one record unless given --, its
 * derived maskings handed back as sent; closed with its test.
 */
async function workerOn(t: TestContext, at: Harness, records: (request: Attempt) => Outcome = ONE_RECORD) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${at.scratch.name}`;
    const database = connectDatabase(url.toString(), { max: 4 });
    const endings: JobEnded[] = [];
    const told: Array<() => void> = [];
    const transport = providerDouble((sent) => (sent.caller.startsWith(RECORDS_CALLER) ? records(sent) : stageAnswer(sent.caller)));
    const timers: Array<() => void> = [];
    const worker = createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        masker: stagesMasker(), database, models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' },
        now: at.clock.now,
        // The worker's timers the suite never fires: its jobs come by their notifications.
        timer: (_ms, fire) => { timers.push(fire); return () => {}; },
        onEnded: (ended) => { endings.push(ended); for (const resolve of told.splice(0)) resolve(); },
        // The harness's logger: the worker's lines beside the requests', as two processes' would be read together.
        logger: at.logger,
    });
    // Closed by its test before the harness drops the database under it: the worker's timers fired until it has closed,
    // the drain's among them, which it arms once it has stopped listening.
    const close = async () => {
        let closed = false;
        const closing = worker.close({ drainMs: 1 }).finally(() => { closed = true; });
        for (let tick = 0; !closed && tick < 400; tick++) {
            for (const fire of timers.splice(0)) fire();
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        // A close that never settles fails the test, its connections closed all the same, so that the file ends.
        await database.close();
        assert.ok(closed, 'the worker closed within its drain');
        await closing;
    };
    try {
        await worker.start();
    } catch (error) {
        await database.close();
        throw error;
    }
    const ended = async (n: number) => {
        while (endings.length < n) {
            if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${n} endings`);
            await new Promise<void>((resolve) => { told.push(resolve); t.signal.addEventListener('abort', () => resolve(), { once: true }); });
        }
    };
    return { worker, endings, ended, transport, close };
}

/** The stages' jobs of the version a write's page was received into, in their order: their ids, as stageJobOf derives them from its first's. */
async function stagesOf(at: Harness, pageJobId: string): Promise<string[]> {
    const [{ document_id: documentId, document_version: version }] = await at.scratch.sql<Array<{ document_id: string; document_version: number }>>`
        SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${pageJobId}`;
    const stages = await at.scratch.sql<Array<{ job_id: string }>>`
        SELECT job_id FROM core.ingest_jobs WHERE kind = 'stage' AND document_id = ${documentId} AND document_version = ${version} ORDER BY stage`;
    assert.equal(stages[0]?.job_id, await firstStageOf(at.scratch.db, pageJobId));
    return stages.map((row) => row.job_id);
}

test('the whole path: the job a request enqueued is woken, run and written by a worker through its version\'s three stages, as the subject the masker vouched for', WAITS, async (t: TestContext) => {
    const whole = await startHarness();
    let running: Awaited<ReturnType<typeof workerOn>> | undefined;
    // The worker first: the harness's close drops the database it listens on.
    t.after(async () => {
        try {
            await running?.close();
        } finally {
            await whole.close();
        }
    });
    const w = rows(whole);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.member('prj', 'default', 'member');
    running = await workerOn(t, whole);
    const sent = body();
    const reply = await whole.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(whole, 'member'), body: sent });
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const { jobId } = reply.body as { jobId: string };
    // The write's page held for its version, of one page, complete at once: its three stages, each woken by the one before it.
    await running.ended(3);
    const stages = await stagesOf(whole, jobId);
    assert.deepEqual(running.endings, stages.map((stage) => ({ jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } })),
        'its passage, its brief and its record, each stage in its order');
    const [page] = await whole.scratch.sql<Array<{ state: string; outcome: unknown; request: unknown }>>`SELECT state, outcome, request FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    assert.deepEqual([page?.state, page?.outcome, page?.request], ['succeeded', { written: 1 }, null], 'the page the 202 named, ended by its first stage, its content dropped');
    // The 202's line names its job and its document, by the core's id, with its version; each attempt's line its stage's job, the same
    // document and version, and its stage: the only ids either holds -- no body, no key, no project, Space or subject in either.
    const accepted = whole.lines.find((line) => line.message === 'http_answered' && line.status === 202) as { outcome: { jobId: string; documentId?: string; version?: number }; operation: string };
    const attempts = whole.lines.filter((line) => line.message === 'job_attempt_ended') as Array<{ jobId: string; state: string; documentId?: string; version?: number; stage?: number }>;
    const said = JSON.stringify(whole.lines);
    assert.ok(![sent.source.content, sent.source.memoryId, 'prj', '"member"', '"default"', PERSON].some((text) => said.includes(text)), said);
    // What the stages wrote, as the subject the masker vouched for: the version's passage, its brief, its record in the subject's namespace.
    const [document] = await whole.scratch.sql<Array<{ document_id: string; version: number; stage: number; brief: { title: string } | null }>>`
        SELECT d.document_id, d.version, d.stage, d.brief FROM core.documents d JOIN core.ingest_jobs j ON j.document_id = d.document_id WHERE j.job_id = ${jobId}`;
    assert.deepEqual([accepted.operation, accepted.outcome, attempts.map((one) => [one.jobId, one.state, one.documentId, one.version, one.stage])],
        ['internalIngestMasked', { jobId, documentId: document?.document_id, version: 1 }, stages.map((stage, i) => [stage, 'succeeded', document?.document_id, 1, i + 1])]);
    assert.deepEqual([document?.version, document?.stage, document?.brief?.title], [1, 3, 'A meeting']);
    const passages = await whole.scratch.sql<Array<{ text: string; tags: string[] }>>`SELECT text, tags FROM core.passages WHERE document_id = ${document!.document_id}`;
    assert.deepEqual(passages.map((r) => [r.text, r.tags]), [[sent.source.content, [PERSON]]]);
    const written = await whole.scratch.sql<Array<{ owner_kind: string; owner_id: string; memory_type: string; extracted_fields: unknown; document_version: number }>>`
        SELECT owner_kind, owner_id, memory_type, extracted_fields, document_version FROM core.memories WHERE project_id = 'prj' AND document_id = ${document!.document_id}`;
    assert.deepEqual(written.map((r) => [r.owner_kind, r.owner_id, r.memory_type, r.extracted_fields, r.document_version]),
        [['subject', 'member', 'event', { name: 'the meeting', date: '2024-03-01' }, 1]]);
});

// ------------------------------------------------------------------------------------------------- an operation asked again

/** A world of its own for a test that runs a worker: a project, its Space, a member and an owner. */
async function ownWorld(t: TestContext, options: Parameters<typeof startHarness>[0] = {}) {
    const own = await startHarness(options);
    const world = { harness: own, running: undefined as Awaited<ReturnType<typeof workerOn>> | undefined };
    // The worker first: the harness's close drops the database it listens on.
    t.after(async () => {
        try {
            await world.running?.close();
        } finally {
            await own.close();
        }
    });
    const w = rows(own);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.member('prj', 'default', 'member');
    return world;
}

/** The clients' writes' jobs of a harness's database, in their order of arrival: each write's page, its version's stage beside it not among them (jobCount). */
async function jobsOf(at: Harness): Promise<Array<{ job_id: string; state: string; document_id: string }>> {
    return at.scratch.sql`SELECT job_id, state, document_id FROM core.ingest_jobs WHERE kind = 'page' ORDER BY enqueued_at, job_id`;
}

/** What a memory's document holds: the version a reader sees, its passages' texts, and its records' names, in their order. */
async function documentOf(at: Harness, memoryId: string): Promise<{ readonly version: number; readonly texts: string[]; readonly records: unknown[] }> {
    const [document] = await at.scratch.sql<Array<{ document_id: string; version: number }>>`
        SELECT d.document_id, d.version FROM core.documents d JOIN core.ingest_jobs j ON j.document_id = d.document_id
        WHERE j.project_id = 'prj' AND j.memory_id = ${memoryId} AND j.kind = 'page' LIMIT 1`;
    if (document === undefined) return { version: 0, texts: [], records: [] };
    const texts = await at.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE project_id = 'prj' AND document_id = ${document.document_id} ORDER BY ordinal`;
    const records = await at.scratch.sql<Array<{ extracted_fields: { name: string } }>>`
        SELECT extracted_fields FROM core.memories WHERE project_id = 'prj' AND document_id = ${document.document_id} ORDER BY passage_ordinal, memory_id`;
    return { version: document.version, texts: texts.map((r) => r.text), records: records.map((r) => r.extracted_fields.name).sort() };
}

/** Records that answer two the first time and one the second: a model that does not answer a section twice the same. */
function twoThenOne(): (request: Attempt) => Outcome {
    let extractions = 0;
    return () => (++extractions === 1 ? recordsOf('CTO', 'CEO') : recordsOf('CFO'));
}

// @lesson -- a request its client leaves while its job's statement waits on the server ends once the statement has answered, its cancel
// come, its line naming how (packages/db, `settled`): nothing written. Red where the request ends at once, its statement left to commit.
test('a request its client leaves while its job\'s statement waits on the server ends once the statement has, its cancel come: its line names it cancelled, and nothing is written', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const rowTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = own.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.clusters WHERE project_id = 'prj' AND cluster_id = 'default' FOR UPDATE`;
        taken();
        await released;
    });
    await rowTaken;
    const before = own.answered.length;
    const client = new AbortController();
    const sent = own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member'), body: body(), signal: client.signal }).catch(() => 'gone');
    await waitingOnLocks(t, own, 1);
    client.abort();
    await sent;
    // The boundary records the answer once the route has ended: the event, never a time.
    for (;;) {
        if (own.answered.length > before) break;
        t.signal.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.deepEqual(own.answered.at(-1)?.outcome, { failure: 'IngestJobFailure', code: '57014', settled: 'cancelled' });
    assert.equal(own.logger.refusals().total, 0, 'the line holds it');
    release();
    await holder;
    assert.equal((await jobsOf(own)).length, 0, 'nothing written');
});

/** Resolves once the server's clock is past the start of the statement waiting on a lock and `ms` after it: its request's time, there. */
async function pastItsTime(t: TestContext, at: Harness, ms: number): Promise<void> {
    for (;;) {
        const [waiter] = await heldWaiters(at.scratch.sql, at.scratch.name);
        if (waiter !== undefined && waiter.waitedMs > ms) return;
        t.signal.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** Resolves once no statement runs on the harness's database but the suite's own: one its request's end left, done. */
async function statementsEnded(t: TestContext, at: Harness): Promise<void> {
    for (;;) {
        const [{ n }] = await at.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = ${at.scratch.name} AND state = 'active' AND pid <> pg_backend_pid()`;
        if (n === 0) return;
        t.signal.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

// @lesson -- a request whose job's statement waits on the Space's row, its cancel lost as a pooler drops it, the server's check of its
// client off, is answered -- its client gone, at its deadline, at the grace -- and the statement, the row let go after, writes nothing
// (`late`). Red where the enqueue carries no time of its request, or the policy's bound on an ended statement outlasts the grace.
test('a request whose job\'s statement waits on the server, its cancel lost, ends -- its client gone, at its deadline, at the deadline\'s grace --, and the statement, let go after the answer, writes nothing', { timeout: 30_000 }, async (t: TestContext) => {
    const DEADLINE = 2_000;
    const answers: Record<string, unknown> = {};
    for (const how of ['client gone', 'deadline', 'grace'] as const) {
        // A pooler between: the server never sees its client go. The ended statement's bound the policy's, whatever the policy's default.
        const world = await ownWorld(t, { relay: { holding: 'cancel' }, deadlineMs: DEADLINE, statements: { clientConnectionCheckIntervalMs: null, endedStatementBoundMs: 500 } });
        const own = world.harness;
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        t.signal.addEventListener('abort', () => release(), { once: true });
        let taken!: () => void;
        const rowTaken = new Promise<void>((resolve) => { taken = resolve; });
        const holder = own.scratch.sql.begin(async (tx) => {
            await tx`SELECT 1 FROM core.clusters WHERE project_id = 'prj' AND cluster_id = 'default' FOR UPDATE`;
            taken();
            await released;
        });
        await rowTaken;
        const before = own.answered.length;
        const client = new AbortController();
        const sent = own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member'), body: body(), signal: client.signal })
            .then((reply) => reply.status, () => 'gone');
        await waitingOnLocks(t, own, 1);
        own.relay!.hold(true);
        if (how === 'client gone') {
            client.abort();
        } else {
            // The boundary's timers, which a server fires once the request's time has passed: fired once the server's clock says it has.
            await pastItsTime(t, own, DEADLINE);
            own.timer.fireAll();
            if (how === 'grace') {
                await own.timer.whenArmed();
                own.timer.fireAll();
            }
        }
        for (;;) {
            if (own.answered.length > before) break;
            t.signal.throwIfAborted();
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        answers[how] = own.answered.at(-1)?.outcome;
        assert.equal((await jobsOf(own)).length, 0, `${how}: no job at the answer`);
        release();
        await holder;
        await statementsEnded(t, own);
        assert.equal((await jobsOf(own)).length, 0, `${how}: nothing written after the request's end`);
        assert.equal(await sent, how === 'client gone' ? 'gone' : 503, how);
        own.relay!.release();
        own.relay!.hold(false);
    }
    assert.deepEqual(answers, {
        'client gone': { failure: 'IngestJobFailure', code: '57014', settled: 'unknown' }, deadline: { deadline: 'passed', settled: 'unknown' }, grace: { deadline: 'route_did_not_end' },
    }, 'each answer, and how its route said the statement ended');
    assert.ok(STATEMENT_POLICY.endedStatementBoundMs < DEADLINE_GRACE_MS, 'the policy\'s bound ends within the boundary\'s grace');
});

/**
 * A request of `own` whose job's statement waits on the project's row a transaction of the suite holds, as its deletion does, rolled back:
 * answered at its deadline or its client gone, the row let go after the answer; or the row let go within its time. Its answer's line, and
 * the page jobs then.
 */
async function waitingOnHeld(t: TestContext, own: Harness, how: 'deadline' | 'client gone' | 'within its time', deadline: number) {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const rowTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = own.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.projects WHERE project_id = 'prj' FOR UPDATE`;
        taken();
        await released;
        throw new Error('TEST rolled back');
    }).catch((error: unknown) => { if ((error as Error).message !== 'TEST rolled back') throw error; });
    await rowTaken;
    const before = own.answered.length;
    const client = new AbortController();
    // The page names a person the registry does not know yet: its claim writes an identity.
    const sent = own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member'), body: body(), signal: client.signal })
        .then((reply) => reply.status, () => 'gone');
    await waitingOnLocks(t, own, 1);
    if (how === 'within its time') {
        release();
        await holder;
        return { sent: await sent, outcome: undefined, atTheAnswer: null, after: (await jobsOf(own)).length };
    }
    own.relay!.hold(true);
    if (how === 'client gone') {
        client.abort();
    } else {
        await pastItsTime(t, own, deadline);
        own.timer.fireAll();
    }
    for (;;) {
        if (own.answered.length > before) break;
        t.signal.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const outcome = own.answered.at(-1)?.outcome;
    const atTheAnswer = (await jobsOf(own)).length;
    release();
    await holder;
    await statementsEnded(t, own);
    const after = (await jobsOf(own)).length;
    own.relay!.release();
    own.relay!.hold(false);
    return { sent: await sent, outcome, atTheAnswer, after };
}

// @lesson -- an enqueue that passed its time check waits on no lock another transaction holds: the project's row, which its keys' checks
// lock at its end, is taken in the statement before `late`, which then refuses it once its time has passed -- the row let go after the
// answer, nothing written; within its time, the page written (the control). Red where the statement leaves the project's row to its end.
test('a request whose job\'s statement waits on the project\'s row, its cancel lost, ends at its deadline or its client gone, and the statement, the row let go after the answer, writes nothing; the row let go within its time, the page is written', { timeout: 45_000 }, async (t: TestContext) => {
    const DEADLINE = 2_000;
    const seen: Record<string, unknown> = {};
    for (const how of ['deadline', 'client gone', 'within its time'] as const) {
        // A pooler between: the server never sees its client go, and the cancel is held at the relay. The control's time far, so that
        // its row is let go within it however slow the machine.
        const world = await ownWorld(t, { relay: { holding: 'cancel' }, deadlineMs: how === 'within its time' ? 15_000 : DEADLINE,
            statements: { clientConnectionCheckIntervalMs: null, endedStatementBoundMs: 500 } });
        seen[how] = await waitingOnHeld(t, world.harness, how, DEADLINE);
    }
    assert.deepEqual(seen, {
        deadline: { sent: 503, outcome: { deadline: 'passed', settled: 'unknown' }, atTheAnswer: 0, after: 0 },
        'client gone': { sent: 'gone', outcome: { failure: 'IngestJobFailure', code: '57014', settled: 'unknown' }, atTheAnswer: 0, after: 0 },
        'within its time': { sent: 202, outcome: undefined, atTheAnswer: null, after: 1 },
    });
});

// @lesson -- a 57014 does not say that a write did not happen (packages/db/src/index.ts): red with the operation named by
// its memory id rather than its key, a client answered 503 at its deadline that asked again had a second job enqueued, which
// extracted again, and a model that answered otherwise left CFO and CEO -- neither answer. The ingest by document: the job is
// the write's page, its version's stages the work.
test('a request answered at its deadline whose job was enqueued all the same, asked again with its key: the job of the first time named again, nothing enqueued, and the version as its one run of stages left it', WAITS, async (t: TestContext) => {
    // The server's check of its client off, as a pooler between keeps it from seeing its client gone: the statement left on the server
    // runs to its end when the lock is let go, within its request's time.
    const world = await ownWorld(t, { relay: { holding: 'cancel' }, statements: { clientConnectionCheckIntervalMs: null } });
    const slow = world.harness;
    const sent = body();
    const key = freshKey();
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    // The Space's row held: the job's insert waits on it in its foreign key's check, once it runs -- a lock on the table
    // would hold the statement at its parse, before it runs, and a client gone then leaves it unrun.
    const holder = slow.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.clusters WHERE project_id = 'prj' AND cluster_id = 'default' FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    const answered = slow.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(slow, 'member', { 'idempotency-key': key }), body: sent, signal: t.signal });
    await waitingOnLocks(t, slow, 1);
    // The deadline passes with the job's statement on the server, its cancel held as a pooler that drops it would; the row let go while
    // the request waits for the statement, which commits: the answer is the deadline's all the same.
    slow.relay!.hold(true);
    slow.timer.fireAll();
    release();
    await holder;
    const first = await answered;
    assert.equal(first.status, 503);
    assert.deepEqual(first.body, refusal('deadline_exceeded'));
    assert.deepEqual(slow.answered.at(-1)?.outcome, { deadline: 'passed', settled: 'completed' }, 'its line says the statement committed');
    assert.equal((await jobsOf(slow)).length, 1, 'the job written before the request ended');
    slow.relay!.release();
    slow.relay!.hold(false);
    const [written] = await jobsOf(slow);
    // The client asks again, with its key: the job of the first time.
    const second = await slow.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(slow, 'member', { 'idempotency-key': key }), body: sent });
    assert.equal(second.status, 202, JSON.stringify(second.body));
    assert.deepEqual(second.body, { status: 'Accepted', jobId: written.job_id, state: 'queued', repeated: true, documentId: written.document_id, version: 1 });
    assert.deepEqual(slow.answered.at(-1)?.outcome, { jobId: written.job_id, repeated: true, documentId: written.document_id, version: 1 });
    assert.deepEqual((await jobsOf(slow)).map((j) => j.job_id), [written.job_id], 'no job enqueued for the asking again');
    world.running = await workerOn(t, slow, twoThenOne());
    await world.running.ended(3);
    const stages = await stagesOf(slow, written.job_id);
    assert.deepEqual(world.running.endings.map((e) => [e.jobId, e.state, e.outcome]), stages.map((stage, i) => [stage, 'succeeded', { written: i === 2 ? 2 : 1 }]),
        'one version, its stages run once: its passage, its brief, its two records');
    assert.deepEqual((await jobsOf(slow)).map((j) => [j.job_id, j.state]), [[written.job_id, 'succeeded']], 'the page the first request enqueued, ended by its stage');
    assert.deepEqual(await documentOf(slow, sent.source.memoryId), { version: 1, texts: [sent.source.content], records: ['CEO', 'CTO'] }, 'the version as its one run of stages left it');
    assert.equal(world.running.transport.attempts.filter((a) => a.caller.startsWith(RECORDS_CALLER)).length, 1, 'one extraction of the records');
});

// @lesson -- red with an operation asked again enqueued again: with a model that answers the same, the family had one row,
// and its centroid counted it twice, point_count 2 where one ingest leaves 1. The ingest by document: one page, one version.
test('an operation whose 202 was lost, asked again: one job, one version and its stages once, its records written once', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    const sent = body();
    const headers = await headersOf(own, 'member');
    const first = await own.request('POST', '/v1/ingest', { service: masker, headers, body: sent });
    const second = await own.request('POST', '/v1/ingest', { service: masker, headers, body: sent });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(second.body, askedAgain(first), 'the same job, asked again');
    assert.equal((await jobsOf(own)).length, 1);
    const [{ n: received }] = await own.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.document_receipts WHERE project_id = 'prj'`;
    assert.equal(received, 1, 'one version received');
    world.running = await workerOn(t, own);
    await world.running.ended(3);
    assert.deepEqual(world.running.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], 'its three stages, each once');
    assert.deepEqual(await documentOf(own, sent.source.memoryId), { version: 1, texts: [sent.source.content], records: ['the meeting'] }, 'its record written once');
});

// @lesson -- red with an operation asked again enqueued again: with a model that answers otherwise, the family held CFO
// and CEO, two jobs succeeded, written 2 and written 1.
test('an operation asked again whose model would answer otherwise: one extraction, and the version\'s records its answer, never a mix of two', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    const sent = body();
    const headers = await headersOf(own, 'member');
    const first = await own.request('POST', '/v1/ingest', { service: masker, headers, body: sent });
    const second = await own.request('POST', '/v1/ingest', { service: masker, headers, body: sent });
    assert.deepEqual(second.body, askedAgain(first), 'the same job');
    world.running = await workerOn(t, own, twoThenOne());
    await world.running.ended(3);
    assert.deepEqual(world.running.endings.map((e) => [e.state, e.outcome]), [['succeeded', { written: 1 }], ['succeeded', { written: 1 }], ['succeeded', { written: 2 }]]);
    assert.equal(world.running.transport.attempts.filter((a) => a.caller.startsWith(RECORDS_CALLER)).length, 1, 'one extraction of the records');
    assert.deepEqual((await documentOf(own, sent.source.memoryId)).records, ['CEO', 'CTO']);
});

// @lesson -- red with a request asked again written again: an older request asked again after a newer one of the same family
// wrote the older back over it. Another key on the same family is an update, and runs behind the first. The ingest by document:
// the update is the memory's document's next version.
test('a request, a newer one of the same memory with its own key, then the first asked again with its key: the update is the next version, and the asking again leaves it', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    const memory = memoryId();
    const older = body({ memoryId: memory, content: `Met ${PERSON} as CTO yesterday.` });
    const newer = body({ memoryId: memory, content: `Met ${PERSON} as CEO yesterday.` });
    const olderKey = freshKey();
    world.running = await workerOn(t, own, (sent) => recordsOf(/as (\w+) yesterday/.exec(sent.prompt)?.[1] ?? 'none'));
    const a = await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member', { 'idempotency-key': olderKey }), body: older });
    await world.running.ended(3);
    assert.deepEqual(await documentOf(own, memory), { version: 1, texts: [older.source.content], records: ['CTO'] });
    // The update: another operation on the memory, its own key -- a new job, the document's next version, its stages after the first's.
    const b = await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member'), body: newer });
    assert.equal(b.status, 202, JSON.stringify(b.body));
    assert.notDeepEqual(b.body, a.body, 'another operation, another job');
    await world.running.ended(6);
    assert.deepEqual(world.running.endings.map((e) => [e.state, e.outcome]), Array.from({ length: 6 }, () => ['succeeded', { written: 1 }]), 'both versions written');
    assert.deepEqual(await documentOf(own, memory), { version: 2, texts: [newer.source.content], records: ['CEO'] }, 'the update written');
    // The first asked again, with its key: its own job, finished; nothing enqueued, nothing written.
    const again = await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member', { 'idempotency-key': olderKey }), body: older });
    assert.deepEqual(again.body, askedAgain(a, 'succeeded'), 'the first operation\'s job, as it has come to');
    assert.equal((await jobsOf(own)).length, 2);
    assert.deepEqual(await documentOf(own, memory), { version: 2, texts: [newer.source.content], records: ['CEO'] }, 'the update left as it is');
    const [{ n: stages }] = await own.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'stage' AND project_id = 'prj'`;
    assert.deepEqual([world.running.endings.length, stages], [6, 6], 'no stage enqueued, none ran');
});

test('an operation asked again: its job whatever it has come to, under its ticket\'s key; another request under its key 422; and a key past its job\'s row a new operation', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    const sent = body();
    const key = freshKey();
    const asked = async (other: unknown, withKey = key) => own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, 'member', { 'idempotency-key': withKey }), body: other });
    const first = await asked(sent);
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const { jobId } = first.body as { jobId: string };
    const again = await asked(sent);
    assertDeclared202(again);
    assert.deepEqual(again.body, { ...(first.body as object), repeated: true });
    assert.equal(again.headers.get('location'), first.headers.get('location'));
    // The same F, whatever was sealed anew beside it: the masker resealed the request past its envelope's life, and it is the same
    // request: another namespace, other ciphertexts.
    const resealed = { source: sent.source, sealed: { ...sent.sealed, namespace: namespaceOf(), dictionary: [Buffer.from(blobUnder(0, 0xcd)).toString('base64url')] } };
    assert.deepEqual((await asked(resealed)).body, { ...(first.body as object), repeated: true });
    // Another request under the key, as F says -- another content, another memory id, other anchors, a Tier 3 value alone -- is 422,
    // and enqueues nothing, for the one statement as any admitted request. (One the gate refuses is refused at the admission first: the
    // operation is looked up only for a request admitted.)
    for (const [what, other] of [
        ['another content', { source: { ...sent.source, content: `${sent.source.content} Again.` } }],
        ['another memory id', { source: { ...sent.source, memoryId: memoryId() } }],
        ['other anchors', { source: { ...sent.source, entityAnchors: [PERSON, '[DATE_1*]'] } }],
        ['a Tier 3 value alone', { source: sent.source }],
    ] as const) {
        own.log.clear();
        const reused = await asked({ ...other, sealed: { ...sent.sealed, fingerprint: randomBytes(32).toString('hex') } });
        assert.equal(reused.status, 422, `${what}: ${JSON.stringify(reused.body)}`);
        assert.deepEqual(reused.body, refusal('idempotency_key_reused'));
        assert.deepEqual(own.answered.at(-1)?.outcome, { refusal: 'idempotency_key_reused', jobId });
        const sentStatements = own.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
        assert.equal(sentStatements.length, 1, `${what}: ${sentStatements.join('\n')}`);
    }
    assert.deepEqual((await jobsOf(own)).map((j) => j.job_id), [jobId], 'one job in all');
    // Its job failed: asked again, the same answer -- a new key is a new try.
    await own.scratch.sql`UPDATE core.ingest_jobs SET state = 'failed', attempts = 3, request = NULL, type_map = NULL, tier3_ns = NULL, sealed = NULL, finished_at = now(), outcome = '{"failure":"x"}'::jsonb
                          WHERE job_id = ${jobId}`;
    const afterFailure = await asked(sent);
    assert.deepEqual(afterFailure.body, askedAgain(first, 'failed'), 'a failed job named again, not tried again');
    assert.equal((await jobsOf(own)).length, 1);
    // Its row deleted past its retention: the key names nothing any more, and the request is a new operation, under a namespace of its own.
    await own.scratch.sql`DELETE FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    const afterRetention = await asked({ source: sent.source, sealed: { ...sent.sealed, namespace: namespaceOf() } });
    assert.equal(afterRetention.status, 202, JSON.stringify(afterRetention.body));
    assert.notDeepEqual(afterRetention.body, first.body, 'a new job');
    assert.equal((await jobsOf(own)).length, 1);
});

test('a key is an operation of one subject: another subject\'s request under it is another operation, answered as if the key were new', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    const owner = 'owner';
    const member = 'member';
    const sent = body();
    const key = freshKey();
    const mine = await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, member, { 'idempotency-key': key }), body: sent });
    assert.equal(mine.status, 202, JSON.stringify(mine.body));
    // The same key for the owner, with another body: neither 422, which would say the key is taken, nor the member's job -- a job of
    // the owner's own, under a memory id of its own. Under the member's memory id, it is the member's family the id names: 409
    // memory_id_taken, nothing of it written (maskedIngest.ts, the memory id).
    const changed = body({ content: 'Met [PERSON_0123456789abcdef] as COO yesterday.' });
    const underTheirs = await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, owner, { 'idempotency-key': key }), body: { ...changed, source: { ...changed.source, memoryId: sent.source.memoryId } } });
    assert.deepEqual([underTheirs.status, (underTheirs.body as { code?: string }).code], [409, 'memory_id_taken'], JSON.stringify(underTheirs.body));
    const theirs = await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, owner, { 'idempotency-key': key }), body: changed });
    assert.equal(theirs.status, 202, JSON.stringify(theirs.body));
    assert.notDeepEqual(theirs.body, mine.body, 'another job');
    const theirsJob = (theirs.body as { jobId: string }).jobId;
    assert.deepEqual(own.answered.at(-1)?.outcome, { jobId: theirsJob, documentId: (await jobsOf(own)).find((j) => j.job_id === theirsJob)?.document_id, version: 1 }, 'enqueued, not asked again');
    // Each asked again under the key names its own.
    assert.deepEqual((await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, owner, { 'idempotency-key': key }), body: changed })).body, askedAgain(theirs));
    assert.deepEqual((await own.request('POST', '/v1/ingest', { service: masker, headers: await headersOf(own, member, { 'idempotency-key': key }), body: sent })).body, askedAgain(mine));
    const subjects = await own.scratch.sql<Array<{ actor_id: string; n: number }>>`
        SELECT actor_id, count(*)::int AS n FROM core.ingest_jobs WHERE actor_kind = 'subject' AND kind = 'page' GROUP BY actor_id ORDER BY actor_id`;
    assert.deepEqual(subjects.map((r) => [r.actor_id, r.n]), [['member', 1], ['owner', 1]]);
});

// @lesson -- red without the route's answer to a refused replacement (ingestRoute.ts, answeredWrite): each fell to the credential's 401,
// which tells a client to sign in again; red with the masked body's replaces unread (contract.ts): the write bound nothing and was received;
// red with the declared 202 taking no replacement bound (packages/surface/src/schemas/jobs.ts): the route answered what it does not declare.
test('a replacement refused is answered as the surface declares it, nothing written: 422 replaces_not_a_memory and replaces_itself, 409 replaces_version_moved; through the route, a version named of a memory none holds; a 202 bound or not, the declared one', WAITS, async () => {
    const answers = (['replaces_not_a_memory', 'replaces_itself', 'replaces_version_moved'] as const).map((reason) => {
        const answer = answeredWrite({ ok: false, refusal: { reason } }, 'prj');
        return [answer.status, (answer.body as { code?: string }).code];
    });
    assert.deepEqual(answers, [[422, 'replaces_not_a_memory'], [422, 'replaces_itself'], [409, 'replaces_version_moved']]);
    assert.deepEqual(answers.map(([status]) => status), [problemOf('replaces_not_a_memory').status, problemOf('replaces_itself').status, problemOf('replaces_version_moved').status]);
    const none = `doc_${'0'.repeat(32)}`;
    const sent = { ...body(), replaces: { document: none, because: 'changed', version: 1 } };
    const reply = await ingest('member', { body: sent, replaces: { document: none, space: null } });
    assert.deepEqual([reply.status, (reply.body as { code?: string }).code, reply.jobs], [409, 'replaces_version_moved', 0], JSON.stringify(reply.body));
    const unbound = await ingest('member', { body: { ...body(), replaces: { document: none, because: 'changed' } }, replaces: { document: none, space: null } });
    assert.deepEqual([unbound.status, (unbound.body as { replacement?: string }).replacement, unbound.jobs], [202, 'unbound', 1], JSON.stringify(unbound.body));
    assertDeclared202(unbound);
    // A memory of the member's, its version one a reader sees, as a first stage of no passage leaves its row: the write that replaces it binds it.
    const memory = `doc_${randomBytes(16).toString('hex')}`;
    await h.scratch.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
            source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source)
        VALUES ('prj', 'default', ${memory}, 'subject', 'member', ${`mem_${memoryId()}`}, 1, 1, 1, ${sourceFingerprint([])}, '{1,1,0}', now(), 1, 'person', 'document')`;
    const bound = await ingest('member', { body: { ...body(), replaces: { document: memory, because: 'wrong' } }, replaces: { document: memory, space: 'default' } });
    assert.deepEqual([bound.status, (bound.body as { replacement?: string }).replacement, bound.jobs], [202, 'bound', 1], JSON.stringify(bound.body));
    assertDeclared202(bound);
});

/** Resolves once `n` backends of the harness's database wait on a lock; bounded by the test. */
async function waitingOnLocks(t: TestContext, at: Harness, n: number): Promise<void> {
    for (;;) {
        const waiting = await heldWaits(at.scratch.sql, at.scratch.name);
        if (waiting === n) return;
        if (t.signal.aborted) throw new Error(`${waiting} backends waited on a lock the lesson holds, not ${n}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

// The race the statement is written for: under READ COMMITTED, a DO NOTHING and a read in the same statement miss a row
// another statement committed after their snapshot.
test('two requests of one operation at once, the second\'s statement begun before the first\'s commits: one job, and both answers name it', WAITS, async (t: TestContext) => {
    const world = await ownWorld(t);
    const own = world.harness;
    const sent = body();
    const headers = await headersOf(own, 'member');
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    // The Space's row held: the first job's insert, its row and its key's index entry written, waits in its foreign key's
    // check, its transaction open.
    const holder = own.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.clusters WHERE project_id = 'prj' AND cluster_id = 'default' FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    try {
        const first = own.request('POST', '/v1/ingest', { service: masker, headers, body: sent, signal: t.signal });
        await waitingOnLocks(t, own, 1);
        // The second's statement takes its snapshot now, before the first commits, and waits at the key's index entry.
        const second = own.request('POST', '/v1/ingest', { service: masker, headers, body: sent, signal: t.signal });
        await waitingOnLocks(t, own, 2);
        release();
        const [one, two] = await Promise.all([first, second]);
        assert.equal(one.status, 202, JSON.stringify(one.body));
        assert.equal(two.status, 202, JSON.stringify(two.body));
        const answers = [one.body, two.body] as Array<{ jobId: string; repeated: boolean }>;
        assert.deepEqual(answers.map((a) => a.jobId), [answers[0].jobId, answers[0].jobId], 'both name the one job');
        assert.deepEqual(answers.map((a) => a.repeated).sort(), [false, true], 'one enqueued it, the other found it');
        const [job] = await jobsOf(own);
        assert.deepEqual((await jobsOf(own)).map((j) => j.job_id), [(one.body as { jobId: string }).jobId]);
        // The one that found the job names its document as the one that wrote it does: its job's.
        const document = { documentId: job?.document_id, version: 1 };
        assert.deepEqual(own.answered.slice(-2).map((a) => a.outcome).sort((x, y) => JSON.stringify(x).length - JSON.stringify(y).length),
            [{ jobId: job?.job_id, ...document }, { jobId: job?.job_id, repeated: true, ...document }]);
    } finally {
        release();
        await holder;
    }
});
