// The edge's internal operations at the core (edgeRoutes.ts), through the real boundary on the internal plane's mTLS, the
// composition's internal listener (application.ts), over a live Postgres: the admission, the job's read and the credential's read
// alone, each one statement counted on the server's log and its round trips on the relay; the credential by its digest, through its
// mother or its family, for its audience alone; the bound credential's digest refused by its own code; the write gate's refusals; the
// ticket the admission mints taken by the masked ingest; and the peer, the masker's alone. Each refusal beside the request that passes.
// The credentials are written by hand (repositories/testing/edgeCredentials.ts): their mints are not this suite's.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { connect as connectTls } from 'node:tls';
import { decideSpaceWrite } from '../../../../packages/kernel-authorization/src/index.ts';
import {
    ADMISSION_TICKET_HEADER, CALL_KEYS_MOST, MAX_TICKET_CHARACTERS, SERVICE_IDENTITY, callersOwn, inClientForm, isEdgeAdmitRequest, isEdgeSpacesAnswer, type EdgeAdmitAnswer,
    type EdgeCallKey, type EdgeCredentialAnswer, type EdgeJobAnswer,
} from '../../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { insertEpochWrap, insertRootWrap } from '../repositories/enclaveWraps.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { insertEdgeChild, insertEdgeMcpToken, insertRefreshFamily, TEST_CLIENT_ID } from '../repositories/testing/edgeCredentials.ts';
import { parseIngestionRequest } from '../ingest/contract.ts';
import { receiptTicketOf, sealedFor } from '../repositories/testing/maskedJob.ts';
import { createScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { mintTicket, verifyTicket, type AdmissionTicket } from './admissionTicket.ts';
import { createCoreListeners } from './application.ts';
import { EDGE_CALL_BODY_LIMIT_BYTES, LARGEST_EDGE_ADMISSION, createEdgeRoutes } from './edgeRoutes.ts';
import { embeddingDouble } from '../embedding/testing/transport.ts';
import { enqueueAdmitted } from './ingestWrite.ts';
import type { RouteRequest } from './server.ts';
import { CONFIGURED_ORIGINS, TEST_ADMISSION_TICKET_KEY, refusal, rows, startHarness, type Harness } from './testing/harness.ts';
import { idempotencyKeyDigest } from './ingestOperation.ts';
import { TEST_OWNER_KEY } from '../repositories/testing/changeOwners.ts';
import { SUBJECT_MAX_BYTES } from '../session/sessions.ts';

const WAITS = { timeout: 30_000 };
const PERSON = '[PERSON_0123456789abcdef]';
const PROJECT = projectIdOf('prj');
const SPACE = spaceIdOf('default');
const THEIRS = projectIdOf('theirs');

let h: Harness;
let decided = 0;
const masker = SERVICE_IDENTITY.masker;

before(async () => {
    h = await startHarness({ relay: { holding: 'cancel' }, decideWrite: (facts, request) => { decided += 1; return decideSpaceWrite(facts, request); } });
    const w = rows(h);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, SPACE);
    await w.space(PROJECT, 'rekeying');
    await w.member(PROJECT, SPACE, 'member');
    await w.member(PROJECT, 'rekeying', 'member');
    await w.user('outsider');
    await w.project('prj-suspended', 'owner', 'suspended');
    await w.space('prj-suspended', SPACE);
    await w.project('prj-frozen', 'owner');
    await w.space('prj-frozen', SPACE);
    await h.scratch.sql`UPDATE core.projects SET state = 'frozen' WHERE project_id = 'prj-frozen'`;
    await h.scratch.sql`UPDATE core.clusters SET state = 'rekeying', current_epoch = 2 WHERE project_id = ${PROJECT} AND cluster_id = 'rekeying'`;
    // The wraps the core carries and never opens: TEST bytes of a wrap's length, under a kid of the grammar.
    await insertRootWrap(h.database.db, { projectId: PROJECT, generation: 0, keyId: `${'A'.repeat(42)}A`, ciphertext: randomBytes(60) });
    await insertEpochWrap(h.database.db, { projectId: PROJECT, clusterId: SPACE, epoch: 0, keyId: `${'A'.repeat(42)}A`, ciphertext: randomBytes(60) });
});
after(async () => { await h?.close(); });

const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
/** An edge credential's bearer as a suite makes one: gbe_ and 43 base64url characters, the first four TEST. */
const edgeBearer = () => `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;

/** A session's child for `subject`, under a bound session of the data plane the exchange minted, its life the child's 15 minutes unless given. */
async function child(subject: string, over: { readonly expiresAt?: Date } = {}) {
    const { bearer: mother } = await h.signIn(subject);
    const [{ session_id: motherId }] = await h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
    const bearer = edgeBearer();
    await insertEdgeChild(h.database.db, motherId, { tokenHash: bearerSecretHash(bearer), subject, createdAt: new Date(h.clock.now()), expiresAt: over.expiresAt ?? new Date(h.clock.now() + 900_000) });
    return { bearer, mother, motherId };
}

/** An MCP host's credential for `subject`, of a family open unless `closed`, its client the suites' unless given. */
async function mcpToken(subject: string, over: { readonly closed?: boolean; readonly clientId?: string } = {}) {
    const now = new Date(h.clock.now());
    const family = await insertRefreshFamily(h.database.db, {
        subject, createdAt: now, expiresAt: new Date(h.clock.now() + 7 * 86_400_000), ...(over.closed === true ? { closedAt: now, closedReason: 'revoked' as const } : {}),
        ...(over.clientId === undefined ? {} : { clientId: over.clientId }),
    });
    const bearer = edgeBearer();
    await insertEdgeMcpToken(h.database.db, family, { tokenHash: bearerSecretHash(bearer), subject, createdAt: now, expiresAt: new Date(h.clock.now() + 900_000) });
    return { bearer, family };
}

type Admission = {
    readonly credentialDigest: string; readonly audience: string; readonly projectId: string; readonly spaceId: string; readonly operation: string; readonly idempotencyKeyDigest: string;
    readonly priorTicket?: string;
};
const admission = (bearer: string, over: Partial<Admission> = {}): Admission => ({
    credentialDigest: sha256(bearer), audience: 'edge-rest', projectId: PROJECT, spaceId: SPACE, operation: 'ingest', idempotencyKeyDigest: sha256(randomUUID()), ...over,
});

async function admit(body: unknown, service: string = masker) {
    h.log.clear();
    const before = decided;
    const reply = await h.request('POST', '/v1/edge/admission', { service, body });
    return { ...reply, statements: statements(), decisions: decided - before, outcome: h.answered.at(-1)?.outcome };
}

async function readJob(body: unknown, service: string = masker) {
    h.log.clear();
    const reply = await h.request('POST', '/v1/edge/job', { service, body });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

async function readCredential(body: unknown, service: string = masker) {
    h.log.clear();
    const reply = await h.request('POST', '/v1/edge/credential', { service, body });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

async function listSpaces(body: unknown, service: string = masker) {
    h.log.clear();
    const reply = await h.request('POST', '/v1/edge/spaces', { service, body });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

const jobs = async () => Number((await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs`)[0]?.n);
const sessionsWritten = async () => Number((await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.authentication_sessions`)[0]?.n);

/** An MCP host's app as its administrator registers it: an mcp_client of `clientId` in `projectId`, its limit a minute or none; its id. */
async function hostApp(projectId: string, clientId: string, requestsPerMinute: number | null, appId = `app_${randomBytes(12).toString('hex')}`) {
    await h.scratch.sql`INSERT INTO core.apps (app_id, project_id, name, kind, mcp_client_id, requests_per_minute, clear_approval, created_by, idempotency_key_digest, request_fingerprint)
        VALUES (${appId}, ${projectId}, 'TEST host', 'mcp_client', ${clientId}, ${requestsPerMinute}, 'unverified', 'owner', ${sha256(`TEST op ${appId}`)}, ${sha256(`TEST request ${appId}`)})`;
    return appId;
}

// ------------------------------------------------------------------------------------------------- the admission

// @lesson -- red with an admission's body bounded by a number of its own (edgeRoutes.ts), under what the masker sends: a write that copies 57 tags, or
// one whose first ticket comes back, refused as too large by a route its writer never called; or with a ticket the core mints longer than the
// grammar hands back (packages/masker-wire, MAX_TICKET_CHARACTERS): a write refused where the Space's epoch turned while it was open.
test('@lesson the largest admission the masker sends is read, each member with room for its longest: its credential answers it, never a bound; one byte more, which the grammar alone would take, is 413; the longest ticket the core mints, a subject at its bound and 64 tags in it, is one the grammar takes back; the other calls keep a bound of their own', WAITS, async () => {
    assert.equal(isEdgeAdmitRequest(LARGEST_EDGE_ADMISSION), true, 'the control: within the grammar');
    assert.equal(isEdgeAdmitRequest({ ...LARGEST_EDGE_ADMISSION, copies: [...LARGEST_EDGE_ADMISSION.copies!, '[PERSON_0123456789abcdef]'] }), false, 'one tag more is not');
    const read = await admit(LARGEST_EDGE_ADMISSION);
    assert.deepEqual([read.status, (read.body as { code?: string }).code, read.statements.length], [401, 'unauthorized', 1], JSON.stringify(read.body));
    const larger = { ...LARGEST_EDGE_ADMISSION, projectId: `${LARGEST_EDGE_ADMISSION.projectId}p` };
    const past = await admit(larger);
    assert.deepEqual([isEdgeAdmitRequest(larger), past.status, (past.body as { code?: string }).code, past.statements.length], [true, 413, 'body_too_large', 0]);
    const { bearer } = await child('member');
    const admitted = await admit(admission(bearer));
    const verified = verifyTicket(h.ticketKey, (admitted.body as EdgeAdmitAnswer).ticket, h.clock.now());
    assert.ok(verified.ok);
    const most = Number.MAX_SAFE_INTEGER;
    const longest = mintTicket(h.ticketKey, {
        ...verified.ticket as AdmissionTicket, sub: 's'.repeat(SUBJECT_MAX_BYTES), ws: LARGEST_EDGE_ADMISSION.projectId, sp: LARGEST_EDGE_ADMISSION.spaceId, rs: LARGEST_EDGE_ADMISSION.spaceId,
        rd: `doc_${'f'.repeat(32)}`, hc: 'f'.repeat(64), lo: most, em: most, rg: most, rt: most, cp: LARGEST_EDGE_ADMISSION.copies!,
    });
    assert.ok(longest.length <= MAX_TICKET_CHARACTERS && isEdgeAdmitRequest({ ...LARGEST_EDGE_ADMISSION, priorTicket: longest }), `${longest.length} of ${MAX_TICKET_CHARACTERS}`);
    const wide = await readCredential({ credentialDigest: 'f'.repeat(EDGE_CALL_BODY_LIMIT_BYTES), audience: 'edge-mcp' });
    assert.deepEqual([wide.status, (wide.body as { code?: string }).code], [413, 'body_too_large'], 'a call that names no tag');
});

test('a live child of a bound session admitted: its subject, a ticket of the core\'s key for its scope and the logout clock, the wraps, the epoch, no job; one statement, no row lock, its one write the subject\'s logout epoch\'s row at its first admission and none after; the gate decided once', WAITS, async () => {
    const { bearer } = await child('member');
    const key = randomUUID();
    const written = await sessionsWritten();
    const reply = await admit(admission(bearer, { idempotencyKeyDigest: sha256(key) }));
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    const answer = reply.body as EdgeAdmitAnswer;
    assert.deepEqual([answer.subject, answer.currentEpoch, answer.job, answer.limits, answer.roots.length, answer.epochKeys.length], ['member', 0, null, null, 1, 1]);
    const verified = verifyTicket(h.ticketKey, answer.ticket, h.clock.now());
    assert.ok(verified.ok, 'the ticket is of the core\'s key');
    const [{ clock }] = await h.scratch.sql<Array<{ clock: string }>>`SELECT coalesce((SELECT value FROM core.logout_clock), 0)::text AS clock`;
    assert.deepEqual([verified.ticket.sub, verified.ticket.aud, verified.ticket.ws, verified.ticket.sp, verified.ticket.op, verified.ticket.idk, verified.ticket.exp, verified.ticket.lo],
        ['member', 'edge-rest', PROJECT, SPACE, 'ingest', sha256(key), Math.floor(h.clock.now() / 1000) + 300, Number(clock)]);
    assert.equal(answer.ticketExpiresAt, verified.ticket.exp);
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    // The one write, the subject's logout epoch's row where it has none (repositories/logoutEpoch.ts, epochRowWritten): no other. The
    // credential a CTE, which the row's insert and the statement both read, so that its subquery is written, and read, once.
    assert.equal(reply.statements[0]!.match(/from "core"\."authentication_sessions" left join "core"\."oauth_refresh_families"/gi)?.length, 1, 'the credential read once');
    assert.match(reply.statements[0]!, /^with "edge_credential" as \(select .*\), "logout_epoch_row" as \(insert into core\.logout_epochs \(subject, epoch\) select "edge_credential"\."subject", 0 from "edge_credential"\s+where not exists \(select 1 from core\.logout_epochs as e \(held_subject\) where e\.held_subject = "edge_credential"\."subject"\)\s+on conflict do nothing\)/is,
        'the epoch\'s row, where the snapshot holds none of the credential\'s subject');
    assert.equal(reply.statements[0]!.match(/insert into/gi)?.length, 1, 'no other insert');
    assert.doesNotMatch(reply.statements[0]!, /for (update|share|no key update|key share)|update core|update "core"|delete from|pg_advisory/i, 'no row lock, no subject\'s lock, no other write');
    assert.equal(reply.decisions, 1, 'the write gate decided once');
    assert.equal(await sessionsWritten(), written, 'nothing written');
    const epochRow = async () => h.scratch.sql<Array<{ epoch: string; xmin: string }>>`SELECT epoch::text, xmin::text FROM core.logout_epochs WHERE subject = 'member'`;
    const [row] = await epochRow();
    assert.equal(row?.epoch, '0', 'the subject\'s row written at 0');
    // Its round trips, on connections the pool has open already: one statement with parameters, two.
    const before = h.relay!.counts();
    assert.equal((await admit(admission(bearer))).status, 200);
    assert.deepEqual([h.relay!.counts().roundTrips - before.roundTrips, h.relay!.counts().connections - before.connections], [2, 0]);
    assert.deepEqual([...await epochRow()], [row], 'the second admission writes nothing over the row: the same version of it');
});

// @lesson -- red with the edge's admission reading no masking profile, or answering none (edgeAdmission.ts, carriedParts; edgeRoutes.ts):
// a write at the edge masking every category whatever the project's administrators switched off, its stamp naming version 0.
test('@lesson the edge\'s admission answers the project\'s masking profile it read in its one statement, which the masker masks the write under', WAITS, async () => {
    const { bearer } = await child('member');
    await h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['city', 'person']::text[], masking_version = 2 WHERE project_id = ${PROJECT}`;
    try {
        const reply = await admit(admission(bearer));
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.deepEqual([(reply.body as EdgeAdmitAnswer).profile, reply.statements.length], [{ version: 2, off: ['person', 'city'] }, 1]);
    } finally {
        await h.scratch.sql`UPDATE core.projects SET masking_off = '{}', masking_version = 0 WHERE project_id = ${PROJECT}`;
    }
});

test('the admission\'s ticket is the masked ingest\'s: the ticket\'s subject and incarnation enqueue the job, and a ticket of another request\'s scope does not', WAITS, async () => {
    const { bearer } = await child('member');
    const key = randomUUID();
    const answer = (await admit(admission(bearer, { idempotencyKeyDigest: sha256(key) }))).body as EdgeAdmitAnswer;
    const ingest = (ticket: string, spaceId = SPACE) => h.request('POST', '/v1/ingest', {
        service: masker, headers: { [ADMISSION_TICKET_HEADER]: ticket, 'x-memory-project-id': PROJECT, 'x-memory-cluster-id': spaceId, 'idempotency-key': key },
        body: { source: { type: 'text', content: `Met ${PERSON}.`, memoryId: randomBytes(16).toString('hex').replace(/^./, '1'), entityAnchors: [PERSON], epoch: 0 }, sealed: sealedFor([PERSON], { fingerprint: randomBytes(32).toString('hex') }) },
    });
    const before = await jobs();
    const otherSpace = await ingest(answer.ticket, 'rekeying');
    assert.deepEqual([otherSpace.status, (otherSpace.body as { code: string }).code, h.answered.at(-1)?.outcome], [401, 'channel_refused', { reason: 'ticket_scope' }]);
    assert.equal(await jobs(), before, 'nothing written');
    const enqueued = await ingest(answer.ticket);
    assert.equal(enqueued.status, 202, JSON.stringify(enqueued.body));
    const [job] = await h.scratch.sql<Array<{ actor_id: string; project_incarnation_id: string }>>`SELECT actor_id, project_incarnation_id FROM core.ingest_jobs WHERE job_id = ${(enqueued.body as { jobId: string }).jobId}`;
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    assert.deepEqual([job?.actor_id, job?.project_incarnation_id], ['member', incarnation]);
    // Asked again with its key: the admission names the job, which a retry compares its fingerprint with.
    const again = (await admit(admission(bearer, { idempotencyKeyDigest: sha256(key) }))).body as EdgeAdmitAnswer;
    assert.equal(again.job?.jobId, (enqueued.body as { jobId: string }).jobId);
    assert.deepEqual(Object.keys(again.job ?? {}).sort(), ['documentId', 'jobId', 'requestFingerprint', 'state', 'version'], 'the wire\'s job: the write\'s document and version beside its three members, as the first 202 names them');
});

test('@lesson the admission takes its request\'s receipt\'s ticket, the ticket\'s rt, each past the one before; admitted again with its first ticket it keeps that receipt, a prior ticket forged or of another key keeping none; a ticket of no rt is forged at the enqueue; and across the doors, a page admitted at the edge before a write the sealed route received after it is overtaken by that write', WAITS, async () => {
    const { bearer } = await child('member');
    const rtOf = (body: unknown) => {
        const verified = verifyTicket(h.ticketKey, (body as EdgeAdmitAnswer).ticket, h.clock.now());
        assert.ok(verified.ok, JSON.stringify(body));
        return verified.ticket.rt;
    };
    const key = randomUUID();
    const first = (await admit(admission(bearer, { idempotencyKeyDigest: sha256(key) }))).body as EdgeAdmitAnswer;
    const rt1 = rtOf(first);
    const rt2 = rtOf((await admit(admission(bearer))).body);
    assert.ok(rt1 >= 1 && rt2 > rt1, `each admission's ticket past the one before: ${rt1}, ${rt2}`);
    assert.equal(rtOf((await admit(admission(bearer, { idempotencyKeyDigest: sha256(key), priorTicket: first.ticket }))).body), rt1, 'its first ticket\'s receipt, kept');
    const otherKey = rtOf((await admit(admission(bearer, { priorTicket: first.ticket }))).body);
    const forged = rtOf((await admit(admission(bearer, { idempotencyKeyDigest: sha256(key), priorTicket: `${first.ticket.slice(0, -4)}AAAA` }))).body);
    assert.ok(otherKey > rt2 && forged > otherKey, `a prior ticket of another key, or forged: a ticket of its own, ${otherKey} and ${forged}`);
    // A ticket of no rt, of the core's MAC all the same: no admission's shape, refused as forged, nothing written.
    const verified = verifyTicket(h.ticketKey, first.ticket, h.clock.now());
    assert.ok(verified.ok);
    const { rt: _, ...noReceipt } = verified.ticket;
    const DOC = 'pdf_7e57000000000001';
    const page = (version: string) => ({ sourceDoc: DOC, pageNumber: 1, pages: '1', version, docType: 'pdf' as const });
    const body = (content: string, version: string) => ({
        source: { type: 'text', content, memoryId: randomBytes(16).toString('hex').replace(/^./, '1'), entityAnchors: [], epoch: 0, pageMetadata: page(version) },
        sealed: sealedFor([], { fingerprint: randomBytes(32).toString('hex') }),
    });
    const enqueue = (ticket: string, sent: unknown) => h.request('POST', '/v1/ingest', {
        service: masker, headers: { [ADMISSION_TICKET_HEADER]: ticket, 'x-memory-project-id': PROJECT, 'x-memory-cluster-id': SPACE, 'idempotency-key': key }, body: sent,
    });
    const before = await jobs();
    const unshaped = await enqueue(mintTicket(h.ticketKey, noReceipt as AdmissionTicket), body('TEST a page of no receipt.', 'a'.repeat(32)));
    assert.deepEqual([unshaped.status, (unshaped.body as { code: string }).code, h.answered.at(-1)?.outcome], [401, 'channel_refused', { reason: 'ticket_forged' }]);
    // A mandate of no boolean, of the core's MAC all the same: refused as forged too.
    const mandated = await enqueue(mintTicket(h.ticketKey, { ...verified.ticket, ad: 'yes' } as unknown as AdmissionTicket), body('TEST a page of no mandate\'s form.', 'c'.repeat(32)));
    assert.deepEqual([mandated.status, h.answered.at(-1)?.outcome], [401, { reason: 'ticket_forged' }]);
    assert.equal(await jobs(), before, 'nothing written');
    // Across the doors: the sealed route's write of the document, its first statement's ticket taken after the edge's admission.
    const sealedBody = body('TEST the correction the sealed route received.', 'b'.repeat(32));
    const { sealed, ...sent } = sealedBody;
    const parsed = parseIngestionRequest(sent);
    assert.ok(parsed.ok);
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    const received = await enqueueAdmitted(h.database.db, { kind: 'subject', subject: 'member' }, {
        scope: { projectId: PROJECT, clusterId: SPACE }, request: parsed.request, body: sent, sealed, idempotencyKeyDigest: idempotencyKeyDigest(randomUUID()), jobId: `job_${randomBytes(16).toString('hex')}`,
        at: new Date(h.clock.now()), erasureMark: 0, registryGeneration: 0, receiptTicket: await receiptTicketOf(h.scratch.db), projectIncarnationId: incarnation, host: null,
        reader: { kind: 'subject', subject: 'member' }, administered: false, replacedIn: [],
    });
    assert.ok(received.ok && received.named.state === 'queued', JSON.stringify(received));
    const overtaken = await enqueue(first.ticket, body('TEST the older page the edge admitted first.', 'a'.repeat(32)));
    assert.equal(overtaken.status, 202, JSON.stringify(overtaken.body));
    assert.deepEqual([(overtaken.body as { state: string }).state, (overtaken.body as { repeated: boolean }).repeated], ['succeeded', false], 'overtaken at its admission');
    const receipts = await h.scratch.sql<Array<{ version_id: string }>>`SELECT r.version_id FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id)
        WHERE d.project_id = ${PROJECT} AND d.source_doc = ${DOC}`;
    assert.deepEqual(receipts.map((r) => r.version_id), ['b'.repeat(32)], 'the sealed route\'s write alone received');
});

test('a credential refused by its digest: no live one, a bound session\'s, another audience\'s, a child expired, its mother revoked; each one statement, nothing past it read; the live child the control', WAITS, async () => {
    const live = await child('member');
    const expired = await child('member', { expiresAt: new Date(h.clock.now() + 1) });
    const orphan = await child('member');
    await h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE session_id = ${orphan.motherId}`;
    const token = await mcpToken('member');
    const closed = await mcpToken('member', { closed: true });
    h.clock.advance(1);
    const cases: Array<[string, Admission, number, string, Record<string, unknown>]> = [
        ['a digest no credential holds', admission(edgeBearer()), 401, 'unauthorized', { reason: 'no_live_session' }],
        ['a bound session\'s digest, its bearer the mother\'s', admission(live.mother), 401, 'bound_credential_requires_request_proof', { refusal: 'bound_credential_requires_request_proof' }],
        ['a child at the hosted MCP\'s audience', admission(live.bearer, { audience: 'edge-mcp' }), 401, 'unauthorized', { reason: 'no_live_session' }],
        ['an MCP host\'s token at the REST edge', admission(token.bearer), 401, 'unauthorized', { reason: 'no_live_session' }],
        ['a child past its end', admission(expired.bearer), 401, 'unauthorized', { reason: 'no_live_session' }],
        ['a child whose mother is revoked', admission(orphan.bearer), 401, 'unauthorized', { reason: 'no_live_session' }],
        ['an MCP host\'s token of a family closed', admission(closed.bearer, { audience: 'edge-mcp' }), 401, 'unauthorized', { reason: 'no_live_session' }],
    ];
    for (const [what, body, status, code, outcome] of cases) {
        const reply = await admit(body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.outcome], [status, code, outcome], `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.statements.length, 1, `${what}: one statement`);
        assert.equal(reply.decisions, 0, `${what}: no gate`);
    }
    // The controls: the live child at the REST edge, the live token at the hosted MCP's.
    assert.equal((await admit(admission(live.bearer))).status, 200);
    assert.equal((await admit(admission(token.bearer, { audience: 'edge-mcp' }))).status, 200);
});

test('a key\'s digest is a bound credential too: 401 bound_credential_requires_request_proof, as the session\'s; a live child the control', WAITS, async () => {
    const keys = apiKeyWorld(h.scratch);
    const written = await keys.key({ projectId: PROJECT, appId: await keys.app(PROJECT), heldBy: 'owner', spaceIds: [SPACE], createdAt: new Date(h.clock.now()) });
    const reply = await admit({ ...admission(edgeBearer()), credentialDigest: sha256(written.bearer) });
    assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.statements.length], [401, 'bound_credential_requires_request_proof', 1]);
    assert.equal((await admit(admission((await child('member')).bearer))).status, 200);
});

test('the write gate\'s refusals, each at its status, in the one statement, decided once, nothing written; the honest admission the control', WAITS, async () => {
    const outsider = await child('outsider');
    const owner = await child('owner');
    const member = await child('member');
    const cases: Array<[string, Admission, number, Record<string, unknown>]> = [
        ['an outsider', admission(outsider.bearer), 403, refusal('not_a_member')],
        ['a project that is not', admission(owner.bearer, { projectId: 'prj-none' }), 404, refusal('project_not_found')],
        ['a project suspended', admission(owner.bearer, { projectId: 'prj-suspended' }), 403, refusal('project_not_active')],
        ['a project frozen', admission(owner.bearer, { projectId: 'prj-frozen' }), 423, refusal('project_frozen')],
        ['a Space that is not', admission(owner.bearer, { spaceId: 'no-such-space' }), 404, refusal('space_not_found')],
        ['a Space rekeying', admission(member.bearer, { spaceId: 'rekeying' }), 409, refusal('space_rekeying', { currentEpoch: 2, state: 'rekeying' })],
    ];
    const written = await sessionsWritten();
    for (const [what, body, status, answer] of cases) {
        const reply = await admit(body);
        assert.equal(reply.status, status, `${what}: ${JSON.stringify(reply.body)}`);
        assert.deepEqual(reply.body, answer, what);
        assert.equal(reply.statements.length, 1, `${what}: one statement`);
        assert.equal(reply.decisions, 1, `${what}: decided once`);
    }
    assert.equal(await sessionsWritten(), written, 'nothing written');
    assert.equal((await admit(admission(member.bearer))).status, 200, 'the control');
});

test('an MCP host\'s credential reads its app in the project: the app\'s id and its limit a minute in the answer, and the host, its family\'s client; none registered, none; a REST child reads no app and names no host', WAITS, async () => {
    const token = await mcpToken('member');
    const before = await admit(admission(token.bearer, { audience: 'edge-mcp' }));
    assert.deepEqual([before.status, (before.body as EdgeAdmitAnswer).limits, (before.body as EdgeAdmitAnswer).host], [200, null, TEST_CLIENT_ID]);
    await hostApp(PROJECT, TEST_CLIENT_ID, 42, `app_${'4'.repeat(24)}`);
    const after = await admit(admission(token.bearer, { audience: 'edge-mcp' }));
    assert.deepEqual([after.status, (after.body as EdgeAdmitAnswer).limits, (after.body as EdgeAdmitAnswer).host], [200, { appId: `app_${'4'.repeat(24)}`, requestsPerMinute: 42 }, TEST_CLIENT_ID]);
    assert.equal(after.statements.length, 1, 'the app in the one statement');
    // A REST child of the same subject reads no app, and names no host.
    const rest = (await admit(admission((await child('member')).bearer))).body as EdgeAdmitAnswer;
    assert.deepEqual([rest.limits, rest.host], [null, null]);
});

// @lesson -- red with the host's app read as a scalar subquery of every app (edgeAdmission.ts, hostAppIn): nothing keeps one app of an MCP
// client in a project -- apps has no unique key on (project_id, mcp_client_id), and the creation checks none --, so two live apps of one
// client id in a project failed the admission's one statement, 21000, a 500 for every ingest of that host there.
test('@lesson two live apps of one MCP client in a project: the admission picks one, the least limit -- none counted as no limit -- then the least id, in its one statement; one app the control', WAITS, async () => {
    const clientId = 'https://two-apps.suite.example/client.json';
    const token = await mcpToken('member', { clientId });
    const admitted = async () => {
        const reply = await admit(admission(token.bearer, { audience: 'edge-mcp' }));
        assert.equal(reply.statements.length, 1, 'one statement');
        return reply;
    };
    const loose = await hostApp(PROJECT, clientId, 40, `app_${'c'.repeat(24)}`);
    const one = await admitted();
    assert.deepEqual([one.status, (one.body as EdgeAdmitAnswer).limits], [200, { appId: loose, requestsPerMinute: 40 }], 'the control, one app');
    await hostApp(PROJECT, clientId, null, `app_${'a'.repeat(24)}`);
    const strict = await hostApp(PROJECT, clientId, 7, `app_${'d'.repeat(24)}`);
    const two = await admitted();
    assert.deepEqual([two.status, (two.body as EdgeAdmitAnswer).limits, two.outcome], [200, { appId: strict, requestsPerMinute: 7 }, undefined], 'the least limit, none as no limit');
    // A tie on the limit: the least id.
    const tied = await hostApp(PROJECT, clientId, 7, `app_${'b'.repeat(24)}`);
    const three = await admitted();
    assert.deepEqual([three.status, (three.body as EdgeAdmitAnswer).limits], [200, { appId: tied, requestsPerMinute: 7 }], 'a tie on the limit, the least id');
});

// @lesson -- red with the admission's replacement read loosely (packages/masker-wire, isEdgeAdmitRequest): one of no form, or beside a page, read
// by the statement; red with it, or the Space its gate admitted, left off the ticket (edgeRoutes.ts, `rd` and `rs`): the enqueue read nothing.
test('@lesson an admission names the memory its payload replaces by its document, never beside a page: one of no form or beside a page 400 before any statement; its ticket names it, and its Space where its gate admits it', WAITS, async () => {
    const { bearer } = await child('member');
    const none = `doc_${'1'.repeat(32)}`;
    for (const [what, over] of [['a memory\'s id', { replaces: `mem_${'1'.repeat(32)}` }], ['beside a page', { replaces: none, page: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: 1 } }]] as const) {
        const reply = await admit(admission(bearer, over as unknown as Partial<Admission>));
        assert.deepEqual([reply.status, reply.statements], [400, []], what);
    }
    const ticketOf = async (replaces: string) => {
        const reply = await admit(admission(bearer, { replaces } as Partial<Admission>));
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        const verified = verifyTicket(h.ticketKey, (reply.body as EdgeAdmitAnswer).ticket, h.clock.now());
        assert.ok(verified.ok);
        return [verified.ticket.rd, verified.ticket.rs];
    };
    assert.deepEqual(await ticketOf(none), [none, null], 'a memory none holds: named, of no Space');
    const memory = `doc_${'2'.repeat(32)}`;
    await h.scratch.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
        VALUES (${PROJECT}, ${SPACE}, ${memory}, 'subject', 'member', ${`mem_${'2'.repeat(32)}`}, 1)`;
    assert.deepEqual(await ticketOf(memory), [memory, SPACE], 'a memory of a Space its gate admits: named, and its Space');
});

test('a body of no admission\'s shape, or a digest of no digest\'s form, is 400 before any statement; the honest body the control', WAITS, async () => {
    const { bearer } = await child('member');
    const cases: Array<[string, unknown]> = [
        ['no body\'s members', {}],
        ['a member more', { ...admission(bearer), more: true }],
        ['the bearer in place of its digest', { ...admission(bearer), credentialDigest: bearer }],
        ['a digest in upper case', { ...admission(bearer), credentialDigest: sha256(bearer).toUpperCase() }],
        ['another audience', { ...admission(bearer), audience: 'edge' }],
        ['another operation', { ...admission(bearer), operation: 'search' }],
        ['a Space of no grammar', { ...admission(bearer), spaceId: 'a b' }],
    ];
    for (const [what, body] of cases) {
        const reply = await admit(body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code], [400, 'invalid_request'], what);
        assert.deepEqual(reply.statements, [], `${what}: no statement`);
    }
    assert.equal((await admit(admission(bearer))).status, 200);
});

/** A key of a hosted MCP's call as the masker names it, drawn for no caller. */
const callKey = (over: Partial<EdgeCallKey> = {}): EdgeCallKey => ({ keyDigest: sha256(randomUUID()), memories: [randomBytes(16).toString('hex')], ...over });

// @lesson -- red with a call's keys taken beside a client's key, at the REST edge, whose client gives its own, or past what one admission probes (packages/masker-wire/
// src/edge.ts, isEdgeAdmitRequest); or with a word of whose the call is taken from the masker.
test('@lesson an admission names its operation by a client\'s key or by a hosted MCP\'s call\'s keys, never both nor neither, and the keys at the hosted MCP\'s audience alone: as many as one admission probes, each once, of their forms, and no caller among them; any other is 400 before any statement', WAITS, async () => {
    const { bearer } = await mcpToken('member');
    const { idempotencyKeyDigest, ...rest } = admission(bearer, { audience: 'edge-mcp' });
    const keys = Array.from({ length: CALL_KEYS_MOST + 1 }, () => callKey());
    const cases: Array<[string, unknown]> = [
        ['neither', rest], ['both', { ...rest, idempotencyKeyDigest, sameCall: [callKey()] }], ['none of a call\'s', { ...rest, sameCall: [] }], ['no list', { ...rest, sameCall: callKey() }],
        ['one past the most', { ...rest, sameCall: keys }], ['one twice', { ...rest, sameCall: [keys[0], keys[0]] }], ['a key in clear', { ...rest, sameCall: [callKey({ keyDigest: 'TEST key' })] }],
        ['no memory', { ...rest, sameCall: [callKey({ memories: [] })] }], ['a memory of no form', { ...rest, sameCall: [callKey({ memories: ['TEST'] })] }],
        ['three memories', { ...rest, sameCall: [callKey({ memories: ['a', 'b', 'c'].map((digit) => digit.repeat(32)) })] }],
        ['the caller among them', { ...rest, sameCall: [{ ...callKey(), subject: 'owner' }] }], ['the caller beside them', { ...rest, sameCall: [callKey()], subject: 'owner', host: TEST_CLIENT_ID }],
    ];
    for (const [what, body] of cases) {
        const reply = await admit(body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.statements], [400, 'invalid_request', []], what);
    }
    const child_ = await child('member');
    const byRest = await admit({ ...rest, credentialDigest: sha256(child_.bearer), audience: 'edge-rest', sameCall: [callKey()] });
    assert.deepEqual([byRest.status, byRest.statements], [400, []], 'at the REST edge');
    const most = await admit({ ...rest, sameCall: keys.slice(1) });
    assert.deepEqual([most.status, most.statements.length], [200, 1], `the control: ${JSON.stringify(most.body).slice(0, 200)}`);
});

// @lesson -- red with the ticket of a call naming the key as the masker drew it (edgeRoutes.ts, `idk`), under which two hosts of one person would write one job; or with a
// call admitted again, its Space's epoch moved meanwhile, given a second receipt's ticket, or the receipt of another of her calls or of another Space's.
test('@lesson the ticket of a hosted MCP\'s call names its own key as its caller\'s, which its enqueue writes the job under; admitted again with it, the call keeps its receipt, and another of her calls with that ticket, or the call with another Space\'s, takes its own; once written, the call\'s admission by any of its keys names its job, and no ticket is taken', WAITS, async () => {
    const { bearer } = await mcpToken('member');
    const { idempotencyKeyDigest: _, ...rest } = admission(bearer, { audience: 'edge-mcp' });
    const ticketOf = async (sameCall: readonly EdgeCallKey[], priorTicket?: string) => {
        const reply = await admit({ ...rest, sameCall, ...(priorTicket === undefined ? {} : { priorTicket }) });
        assert.deepEqual([reply.status, reply.statements.length], [200, 1], JSON.stringify(reply.body));
        const { ticket, job } = reply.body as EdgeAdmitAnswer;
        // A ticket of a job's key names no receipt, which no enqueue takes: its claims are read as they stand.
        return { ticket, job, claims: JSON.parse(Buffer.from(ticket.split('.')[1]!, 'base64url').toString('utf8')) as AdmissionTicket };
    };
    const [own, before] = [callKey(), callKey()];
    const caller = { subject: 'member', host: TEST_CLIENT_ID };
    const first = await ticketOf([own, before]);
    assert.deepEqual([first.job, first.claims.sub, first.claims.idk], [null, 'member', sha256(callersOwn('key', own.keyDigest, caller))]);
    assert.ok(first.claims.rt >= 1);
    assert.equal((await ticketOf([own, before], first.ticket)).claims.rt, first.claims.rt, 'its own receipt, kept');
    assert.ok((await ticketOf([callKey()], first.ticket)).claims.rt > first.claims.rt, 'another call of hers: a receipt of its own');
    const elsewhere = mintTicket(h.ticketKey, { ...first.claims, sp: 'rekeying' });
    assert.ok((await ticketOf([own, before], elsewhere)).claims.rt > first.claims.rt, 'a ticket of the core\'s for another Space: a receipt of its own');
    const memoryId = inClientForm(sha256(callersOwn('memory', own.memories[0]!, caller)).slice(0, 32));
    const enqueued = await h.request('POST', '/v1/ingest', {
        service: masker, headers: { [ADMISSION_TICKET_HEADER]: first.ticket, 'x-memory-project-id': PROJECT, 'x-memory-cluster-id': SPACE },
        body: { source: { type: 'text', content: `Met ${PERSON}.`, memoryId, entityAnchors: [PERSON], epoch: 0 }, sealed: sealedFor([PERSON], { fingerprint: randomBytes(32).toString('hex') }) },
    });
    assert.equal(enqueued.status, 202, JSON.stringify(enqueued.body));
    const { jobId } = enqueued.body as { jobId: string };
    for (const keys of [[own, before], [callKey(), own]]) {
        const { job, claims } = await ticketOf(keys);
        assert.deepEqual([job?.jobId, claims.rt], [jobId, 0]);
    }
});

test('the admission and the job\'s read are the masker\'s alone: the core\'s certificate, a lookalike, no certificate, another authority refused before any statement; the masker\'s the control', WAITS, async () => {
    const { bearer } = await child('member');
    for (const service of [SERVICE_IDENTITY.core, `${masker}.another`, 'genesysbrain-maskerx']) {
        const reply = await admit(admission(bearer), service);
        assert.deepEqual([reply.status, reply.outcome, reply.statements], [401, { reason: 'no_service_identity' }, []], service);
        const read = await readJob({ credentialDigest: sha256(bearer), audience: 'edge-rest', projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` }, service);
        assert.deepEqual([read.status, read.outcome, read.statements], [401, { reason: 'no_service_identity' }, []], service);
    }
    // No certificate, or one of another authority: the handshake ends it, no request reaches the boundary.
    const { hostname, port } = new URL(h.service.url);
    const attempt = (identity: { readonly key?: string; readonly cert?: string }) => new Promise<string>((resolve) => {
        const socket = connectTls({ host: hostname, port: Number(port), ...identity, ca: h.authority.ca, minVersion: 'TLSv1.3', servername: SERVICE_IDENTITY.core, checkServerIdentity: () => undefined });
        let answered = '';
        socket.on('secureConnect', () => socket.write('POST /v1/edge/admission HTTP/1.1\r\nhost: x\r\nconnection: close\r\ncontent-length: 0\r\n\r\n'));
        socket.on('data', (chunk: Buffer) => { answered += chunk.toString('latin1'); });
        socket.on('error', () => resolve('refused'));
        socket.on('close', () => resolve(answered === '' ? 'refused' : answered.split('\r\n')[0]!));
    });
    const answeredBefore = h.answered.length;
    assert.equal(await attempt({}), 'refused', 'no certificate');
    assert.equal(await attempt(testAuthority('TEST another CA').issue(masker)), 'refused', 'the masker\'s name under another CA');
    assert.equal(h.answered.length, answeredBefore, 'no request reached the boundary');
    // A listener of no TLS names no peer: the route refuses it, the handler asked directly as the plain listener would hand it.
    const edge = createEdgeRoutes({ database: h.database, ticketKey: h.ticketKey, now: h.clock.now });
    assert.deepEqual(edge.internalEdgeAdmit.refuseUnread?.({}, null), refusalAnswer());
    assert.deepEqual(edge.internalEdgeGetJob.refuseUnread?.({}, null), refusalAnswer());
    assert.equal(edge.internalEdgeAdmit.refuseUnread?.({}, masker), null, 'the masker\'s identity passes the peer');
    assert.equal((await admit(admission(bearer))).status, 200, 'the control');
});

const refusalAnswer = () => ({ status: 401, headers: { 'www-authenticate': 'Bearer' }, body: refusal('unauthorized'), outcome: { reason: 'no_service_identity' } });

// ------------------------------------------------------------------------------------------------- the job's read

test('the job\'s read: the subject\'s own job, its fields chosen, Retry-After while it waits; another\'s, an absent one, 404; one statement each, no lock, no write', WAITS, async () => {
    const mine = await child('member');
    const theirs = await child('owner');
    const key = randomUUID();
    const answer = (await admit(admission(mine.bearer, { idempotencyKeyDigest: sha256(key) }))).body as EdgeAdmitAnswer;
    const enqueued = await h.request('POST', '/v1/ingest', {
        service: masker, headers: { [ADMISSION_TICKET_HEADER]: answer.ticket, 'x-memory-project-id': PROJECT, 'x-memory-cluster-id': SPACE, 'idempotency-key': key },
        body: { source: { type: 'text', content: `Met ${PERSON}.`, memoryId: randomBytes(16).toString('hex').replace(/^./, '2'), entityAnchors: [PERSON], epoch: 0 }, sealed: sealedFor([PERSON], { fingerprint: randomBytes(32).toString('hex') }) },
    });
    const jobId = (enqueued.body as { jobId: string }).jobId;
    const of = (bearer: string, over: Record<string, unknown> = {}) => ({ credentialDigest: sha256(bearer), audience: 'edge-rest', projectId: PROJECT, jobId, ...over });
    const read = await readJob(of(mine.bearer, { fields: ['attempts'] }));
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.deepEqual(read.body, { job: { jobId, state: 'queued', attempts: 0 }, retryAfterSeconds: 2, subject: 'member', limits: null, host: null });
    assert.equal(read.statements.length, 1);
    assert.doesNotMatch(read.statements[0]!, /for (update|share)|insert into|update core|delete from/i, 'no lock, no write');
    const cases: Array<[string, Record<string, unknown>, number, string]> = [
        ['another subject\'s', of(theirs.bearer), 404, 'job_not_found'],
        ['an absent one', of(mine.bearer, { jobId: `job_${'0'.repeat(32)}` }), 404, 'job_not_found'],
        ['of another project', of(mine.bearer, { projectId: 'prj-frozen' }), 404, 'job_not_found'],
        ['under the mother\'s digest', of(mine.mother), 401, 'bound_credential_requires_request_proof'],
        ['under no credential', of(edgeBearer()), 401, 'unauthorized'],
        ['at the hosted MCP\'s audience', of(mine.bearer, { audience: 'edge-mcp' }), 401, 'unauthorized'],
    ];
    for (const [what, body, status, code] of cases) {
        const reply = await readJob(body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code], [status, code], `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.statements.length, 1, `${what}: one statement`);
    }
    const unknownField = await readJob(of(mine.bearer, { fields: ['request'] }));
    assert.deepEqual([unknownField.status, unknownField.statements], [400, []], 'a field no job answers, before any statement');
});

/** A job of `bearer`'s subject in prj's default Space, through the admission at `audience` and the masked ingest its ticket leads to: its id. */
async function jobOf(bearer: string, audience: 'edge-rest' | 'edge-mcp'): Promise<string> {
    const key = randomUUID();
    const answer = (await admit(admission(bearer, { audience, idempotencyKeyDigest: sha256(key) }))).body as EdgeAdmitAnswer;
    const enqueued = await h.request('POST', '/v1/ingest', {
        service: masker, headers: { [ADMISSION_TICKET_HEADER]: answer.ticket, 'x-memory-project-id': PROJECT, 'x-memory-cluster-id': SPACE, 'idempotency-key': key },
        body: { source: { type: 'text', content: `Met ${PERSON}.`, memoryId: randomBytes(16).toString('hex').replace(/^./, '3'), entityAnchors: [PERSON], epoch: 0 }, sealed: sealedFor([PERSON], { fingerprint: randomBytes(32).toString('hex') }) },
    });
    assert.equal(enqueued.status, 202, 'the job enqueued');
    return (enqueued.body as { jobId: string }).jobId;
}

// @lesson: the job's read and the credential's name their caller, so that the edge holds every call of a host to the host's app's limit,
// not its ingest alone: naming none, they would let a host poll its jobs, list its tools and describe the server at any rate.
test('@lesson the job\'s read names its caller, as the admission does: the subject, the host\'s app in the job\'s project and its limit, the host; another project\'s app not; a REST child none; in its one statement', WAITS, async () => {
    const clientId = 'https://job-reader.suite.example/client.json';
    const token = await mcpToken('member', { clientId });
    const appId = await hostApp(PROJECT, clientId, 9);
    await hostApp('prj-frozen', clientId, 1);
    const jobId = await jobOf(token.bearer, 'edge-mcp');
    const read = await readJob({ credentialDigest: sha256(token.bearer), audience: 'edge-mcp', projectId: PROJECT, jobId });
    assert.equal(read.status, 200, JSON.stringify((read.body as { code?: string }).code));
    const { subject, limits, host } = read.body as EdgeJobAnswer;
    assert.deepEqual([subject, limits, host], ['member', { appId, requestsPerMinute: 9 }, clientId], 'the host\'s app in the job\'s project, never another project\'s');
    assert.equal(read.statements.length, 1, 'one statement');
    // Its round trips, on connections the pool has open already: one statement with parameters, two.
    const before = h.relay!.counts();
    assert.equal((await readJob({ credentialDigest: sha256(token.bearer), audience: 'edge-mcp', projectId: PROJECT, jobId })).status, 200);
    assert.deepEqual([h.relay!.counts().roundTrips - before.roundTrips, h.relay!.counts().connections - before.connections], [2, 0], 'two round trips');
    // A REST child of the same subject: no host, no app, the same job.
    const rest = await readJob({ credentialDigest: sha256((await child('member')).bearer), audience: 'edge-rest', projectId: PROJECT, jobId });
    assert.deepEqual([rest.status, (rest.body as EdgeJobAnswer).subject, (rest.body as EdgeJobAnswer).limits, (rest.body as EdgeJobAnswer).host, rest.statements.length], [200, 'member', null, null, 1]);
});

// @lesson -- red with a host's app read at the REST edge (edgeAdmission.ts, readEdgeAdmission and readEdgeJob; spaceReadFacts.ts,
// readEdgeSpaces: the app read whatever the audience): a session's child names no client, so its statements read core.apps for nothing.
test('@lesson the REST edge\'s statements read no app, its credential naming no host: the admission, the job\'s read and the Spaces\' list name no core.apps and answer no host and no limit; the hosted MCP\'s same three read its host\'s app, its limit in the answer', WAITS, async () => {
    const clientId = 'https://rest-reads.suite.example/client.json';
    const token = await mcpToken('member', { clientId });
    const appId = await hostApp(PROJECT, clientId, 11);
    const { bearer: rest } = await child('member');
    const jobId = await jobOf(rest, 'edge-rest');
    for (const [audience, bearer, caller] of [
        ['edge-rest', rest, { limits: null, host: null }],
        ['edge-mcp', token.bearer, { limits: { appId, requestsPerMinute: 11 }, host: clientId }],
    ] as const) {
        const asked = { credentialDigest: sha256(bearer), audience, projectId: PROJECT };
        for (const [what, reply] of [
            ['the admission', await admit(admission(bearer, { audience }))],
            ['the job\'s read', await readJob({ ...asked, jobId })],
            ['the Spaces\' list', await listSpaces(asked)],
        ] as const) {
            const { limits, host } = reply.body as { limits?: unknown; host?: unknown };
            assert.deepEqual([reply.status, { limits, host }, reply.statements.length], [200, caller, 1], `${what} at ${audience}: ${JSON.stringify(reply.body).slice(0, 300)}`);
            assert.equal(/core"?\."?apps\b/i.test(reply.statements[0]!), audience === 'edge-mcp', `${what} at ${audience}: the host's app read in its statement`);
        }
    }
});

// @lesson -- red with the edge's list silent on the release, or read of no switch (edgeRoutes.ts, internalEdgeListSpaces; repositories/
// spaceReadFacts.ts, readEdgeSpaces), or with the masker reading a Space's release off its form (packages/masker-wire/src/edge.ts,
// isEdgeSpacesAnswer): the hosted MCP's host and the REST edge's caller learn which marked name may pass only after they ask.
test('@lesson the Spaces\' list at the edge says beside each Space its project\'s release of each name\'s family, for the hosted MCP and the REST edge alike, in its one statement; the masker reads it, and refuses a Space whose release is off its form', WAITS, async () => {
    const { bearer: rest } = await child('member');
    const token = await mcpToken('member');
    const as = (released: readonly string[]) => Object.fromEntries(['PERSON', 'ORGANIZATION', 'LOCATION'].map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));
    /** The list at `audience`, each of its Spaces beside `release`, in one statement, and the masker reading it. */
    const listedWith = async (audience: string, bearer: string, release: unknown, what: string) => {
        const reply = await listSpaces({ credentialDigest: sha256(bearer), audience, projectId: PROJECT });
        assert.deepEqual([reply.status, reply.statements.length], [200, 1], JSON.stringify(reply.body).slice(0, 300));
        assert.equal(isEdgeSpacesAnswer(reply.body), true, `${audience}: the masker reads it`);
        const { data } = reply.body as { data: Array<{ release?: unknown }> };
        assert.ok(data.length > 0, `${audience}: a Space at least`);
        assert.deepEqual(data.map((space) => space.release), data.map(() => release), `${audience}: ${what}`);
        return reply;
    };
    for (const [audience, bearer] of [['edge-rest', rest], ['edge-mcp', token.bearer]] as const) await listedWith(audience, bearer, as([]), 'none, the default');
    try {
        await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${PROJECT}, 'LOCATION', 'forbidden', 'on_request'), (${PROJECT}, 'PERSON', 'forbidden', 'forbidden')`;
        for (const [audience, bearer] of [['edge-rest', rest], ['edge-mcp', token.bearer]] as const) {
            const reply = await listedWith(audience, bearer, as(['LOCATION']), 'its switch set, whatever the exits say');
            const body = reply.body as { data: Array<Record<string, unknown>> };
            const [first, ...others] = body.data;
            const off = (space: Record<string, unknown>) => isEdgeSpacesAnswer({ ...body, data: [{ ...first, ...space }, ...others] });
            const { release: _release, ...bare } = first!;
            assert.deepEqual([isEdgeSpacesAnswer({ ...body, data: [bare, ...others] }), off({ release: { PERSON: 'forbidden', ORGANIZATION: 'forbidden' } }),
                off({ release: { ...as([]), LOCATION: 'allowed' } }), off({ release: { ...as([]), EMAIL: 'on_request' } }), off({ release: null })],
            [false, false, false, false, false], `${audience}: no release, a family left out, a level no switch has, a family more, none`);
        }
    } finally {
        await h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
    }
});

// ------------------------------------------------------------------------------------------------- the credential's read

// @lesson -- red with the REST edge's audience taken (packages/masker-wire/src/edge.ts, isEdgeCredentialRequest): a route only the hosted
// MCP calls read a REST child's credential.
test('@lesson the credential\'s read alone is the hosted MCP\'s: a live token 200 with its caller, one statement, no lock, no write; refused by its digest as the admission refuses it, in one statement; the REST edge\'s audience, a body of no shape 400 and another peer 401, before any statement', WAITS, async () => {
    const live = await child('member');
    const expired = await child('member', { expiresAt: new Date(h.clock.now() + 1) });
    const token = await mcpToken('member');
    const closed = await mcpToken('member', { closed: true });
    h.clock.advance(1);
    const ask = (bearer: string, audience: string) => ({ credentialDigest: sha256(bearer), audience });
    const written = await sessionsWritten();
    // The control: the live token at the hosted MCP's audience, its host its family's client.
    const reply = await readCredential(ask(token.bearer, 'edge-mcp'));
    const caller = reply.body as EdgeCredentialAnswer;
    assert.deepEqual([reply.status, caller.subject, caller.host, reply.outcome], [200, 'member', TEST_CLIENT_ID, {}]);
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    assert.match(reply.statements[0]!, /^select /i, 'a SELECT');
    assert.doesNotMatch(reply.statements[0]!, /for (update|share|no key update|key share)|insert into|update core|delete from/i, 'no lock, no write');
    const refusedCases: Array<[string, unknown, string, Record<string, unknown>]> = [
        ['a digest no credential holds', ask(edgeBearer(), 'edge-mcp'), 'unauthorized', { reason: 'no_live_session' }],
        ['a REST child at the hosted MCP\'s audience', ask(live.bearer, 'edge-mcp'), 'unauthorized', { reason: 'no_live_session' }],
        ['a REST child past its end', ask(expired.bearer, 'edge-mcp'), 'unauthorized', { reason: 'no_live_session' }],
        ['an MCP host\'s token of a family closed', ask(closed.bearer, 'edge-mcp'), 'unauthorized', { reason: 'no_live_session' }],
        ['a bound session\'s digest, its bearer the mother\'s', ask(live.mother, 'edge-mcp'), 'bound_credential_requires_request_proof', { refusal: 'bound_credential_requires_request_proof' }],
    ];
    for (const [what, body, code, outcome] of refusedCases) {
        const reply = await readCredential(body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.outcome], [401, code, outcome], `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.statements.length, 1, `${what}: one statement`);
    }
    const malformedCases: Array<[string, unknown]> = [
        ['no body\'s members', {}],
        ['a member more', { ...ask(token.bearer, 'edge-mcp'), projectId: PROJECT }],
        ['the bearer in place of its digest', { credentialDigest: token.bearer, audience: 'edge-mcp' }],
        ['another audience', ask(token.bearer, 'edge')],
        ['the REST edge\'s audience, its live child\'s', ask(live.bearer, 'edge-rest')],
        ['the REST edge\'s audience, an MCP host\'s token', ask(token.bearer, 'edge-rest')],
    ];
    for (const [what, body] of malformedCases) {
        const reply = await readCredential(body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.statements], [400, 'invalid_request', []], what);
    }
    for (const service of [SERVICE_IDENTITY.core, `${masker}.another`]) {
        const reply = await readCredential(ask(token.bearer, 'edge-mcp'), service);
        assert.deepEqual([reply.status, reply.outcome, reply.statements], [401, { reason: 'no_service_identity' }, []], service);
    }
    const edge = createEdgeRoutes({ database: h.database, ticketKey: h.ticketKey, now: h.clock.now });
    assert.deepEqual(edge.internalEdgeCredential.refuseUnread?.({}, null), refusalAnswer());
    assert.equal(await sessionsWritten(), written, 'nothing written');
    // Its round trips, on connections the pool has open already: one statement with parameters, two.
    const before = h.relay!.counts();
    assert.equal((await readCredential(ask(token.bearer, 'edge-mcp'))).status, 200);
    assert.deepEqual([h.relay!.counts().roundTrips - before.roundTrips, h.relay!.counts().connections - before.connections], [2, 0]);
});

// @lesson: the credential's read names no project, so the limit it carries is the host's strictest among the projects its subject owns: an
// administrator adds a person unasked, and would set the rate of their host by the project they added them to.
test('@lesson the credential\'s read names its caller: the strictest app of the host among the projects its subject owns, the least limit then the least id; never one of a project it administers, is a member in or holds nothing in, of a project tombstoned, deleted, of no limit or of another client; one statement, two round trips', WAITS, async () => {
    const clientId = 'https://strictest.suite.example/client.json';
    const token = await mcpToken('member', { clientId });
    const w = rows(h);
    await w.project('prj-owned', 'member');
    await w.project('prj-owned-too', 'member');
    await w.project('prj-administered', 'owner');
    await w.project('prj-stranger', 'owner');
    await w.project('prj-tombstoned', 'member');
    await h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES ('prj-administered', 'member', 'owner')`;
    await h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = 'prj-tombstoned'`;
    const ask = async () => {
        const reply = await readCredential({ credentialDigest: sha256(token.bearer), audience: 'edge-mcp' });
        assert.equal(reply.statements.length, 1, 'one statement');
        return reply;
    };
    // None registered: no limit, the host named.
    const bare = (await ask()).body as EdgeCredentialAnswer;
    assert.deepEqual([bare.subject, bare.limits, bare.host], ['member', null, clientId]);
    // What the subject does not own, is tombstoned or deleted, and what keeps no limit or is another's: none read.
    await hostApp(PROJECT, clientId, 4);
    await hostApp('prj-administered', clientId, 2);
    await hostApp('prj-stranger', clientId, 1);
    await hostApp('prj-tombstoned', clientId, 3);
    const deleted = await hostApp('prj-owned', clientId, 5);
    await h.scratch.sql`UPDATE core.apps SET deleted_at = now(), deleted_by = 'member' WHERE app_id = ${deleted}`;
    await hostApp('prj-owned', clientId, null);
    await hostApp('prj-owned', 'https://another-host.suite.example/client.json', 6);
    assert.deepEqual(((await ask()).body as EdgeCredentialAnswer).limits, null, 'none of the projects it owns keeps one');
    const loose = await hostApp('prj-owned', clientId, 20);
    assert.deepEqual(((await ask()).body as EdgeCredentialAnswer).limits, { appId: loose, requestsPerMinute: 20 }, 'its own project\'s');
    const strict = await hostApp('prj-owned-too', clientId, 12, `app_${'8'.repeat(24)}`);
    assert.deepEqual(((await ask()).body as EdgeCredentialAnswer).limits, { appId: strict, requestsPerMinute: 12 }, 'the strictest of the two it owns');
    // A tie on the limit: the least id.
    const tied = await hostApp('prj-owned', clientId, 12, `app_${'7'.repeat(24)}`);
    assert.deepEqual(((await ask()).body as EdgeCredentialAnswer).limits, { appId: tied, requestsPerMinute: 12 }, 'a tie, the least id');
    const before = h.relay!.counts();
    assert.equal((await ask()).status, 200);
    assert.deepEqual([h.relay!.counts().roundTrips - before.roundTrips, h.relay!.counts().connections - before.connections], [2, 0], 'two round trips');
});

// @lesson: the rule of an MCP host's limit, on adds the routes make: what a stranger gives a person unasked holds on the calls that
// name the stranger's project, and on no other.
test('@lesson a person added unasked to a stranger\'s project, its administrator and a member of its Space: the limit of their host on a call that names no project does not move, their own project\'s moves it, and a call that names the stranger\'s project is held to that project\'s app', WAITS, async () => {
    const clientId = 'https://unasked.suite.example/client.json';
    const w = rows(h);
    await w.project('prj-mine', 'target');
    await w.space('prj-mine', SPACE);
    await w.project(THEIRS, 'stranger');
    await w.space(THEIRS, SPACE);
    const token = await mcpToken('target', { clientId });
    const unnamed = async () => ((await readCredential({ credentialDigest: sha256(token.bearer), audience: 'edge-mcp' })).body as EdgeCredentialAnswer).limits;
    const named = async (projectId: string) => {
        const admitted = await admit(admission(token.bearer, { audience: 'edge-mcp', projectId }));
        return admitted.status === 200 ? (admitted.body as EdgeAdmitAnswer).limits : admitted.status;
    };
    const mine = await hostApp('prj-mine', clientId, 60);
    const theirs = await hostApp(THEIRS, clientId, 1);
    const own = { appId: mine, requestsPerMinute: 60 };
    assert.deepEqual([await unnamed(), await named('prj-mine'), await named(THEIRS)], [own, own, 403], 'before: the stranger\'s project holds nothing of theirs');
    const { bearer } = await h.signIn('stranger', { use: 'admin' });
    const headers = { authorization: `Bearer ${bearer}` };
    for (const path of ['administrators', `spaces/${SPACE}/members`]) {
        assert.equal((await h.request('POST', `/v1/projects/${THEIRS}/${path}`, { headers, body: { subject: 'target' } })).status, 200, path);
        assert.deepEqual(await unnamed(), own, `${path}: the calls that name no project are as before`);
    }
    assert.deepEqual([await named('prj-mine'), await named(THEIRS)], [own, { appId: theirs, requestsPerMinute: 1 }], 'a call that names a project is held to that project\'s app');
    const stricter = await hostApp('prj-mine', clientId, 30);
    assert.deepEqual(await unnamed(), { appId: stricter, requestsPerMinute: 30 }, 'their own project moves it');
});

// @lesson: the credential's read's failure has a name of its own (edgeAdmission.ts, EdgeCredentialReadFailure), which no other suite
// holds: answered under the job read's name, or not caught, every other suite stays green.
test('@lesson the credential\'s read failing is answered under its own name and its code: its answer lost on its way, CONNECTION_CLOSED, 503 with Retry-After, which a retry may answer; a database with no schema, 42P01, 500; the live read the control', WAITS, async () => {
    const clientId = 'https://lost-answer.suite.example/client.json';
    const token = await mcpToken('member', { clientId });
    const ask = { credentialDigest: sha256(token.bearer), audience: 'edge-mcp' };
    // Through the boundary: the server's answer, which holds the family's client, lost by the relay, the session closed.
    const lost = h.relay!.loseNextAnswer(clientId);
    const transient = await readCredential(ask);
    await lost;
    assert.deepEqual([transient.status, (transient.body as { code: string }).code, transient.headers.get('retry-after'), transient.outcome],
        [503, 'unavailable', '5', { failure: 'EdgeCredentialReadFailure', code: 'CONNECTION_CLOSED' }]);
    // The route on a database CREATE DATABASE made, no schema in it: a failure the same read meets again.
    const bare = await createScratchDatabase({ install: false });
    try {
        const edge = createEdgeRoutes({ database: { forRequest: () => bare.db }, ticketKey: h.ticketKey, now: h.clock.now });
        const lasting = await edge.internalEdgeCredential.handle({ body: ask, peer: masker, signal: new AbortController().signal } as unknown as RouteRequest);
        assert.deepEqual([lasting.status, (lasting.body as { code: string }).code, lasting.outcome], [500, 'internal', { failure: 'EdgeCredentialReadFailure', code: '42P01' }]);
    } finally {
        await bare.drop();
    }
    // The control: the same read, answered.
    const control = await readCredential(ask);
    assert.deepEqual([control.status, (control.body as EdgeCredentialAnswer).host, control.outcome], [200, clientId, {}]);
});

// ------------------------------------------------------------------------------------------------- the digest and the key

test('a digest presented as a bearer on a public route of the core is refused, 401, before any statement; the session\'s own bearer the control', WAITS, async () => {
    const { bearer } = await h.signIn('member');
    h.log.clear();
    const refused = await h.request('GET', `/v1/projects/${PROJECT}/jobs/job_${'0'.repeat(32)}`, { headers: { authorization: `Bearer ${bearerSecretHash(bearer)}` }, proof: false });
    assert.deepEqual([refused.status, (refused.body as { code: string }).code, h.answered.at(-1)?.outcome], [401, 'unauthorized', { reason: 'malformed_bearer' }]);
    assert.deepEqual(statements(), []);
    const honest = await h.request('GET', `/v1/projects/${PROJECT}/jobs/job_${'0'.repeat(32)}`, { headers: { authorization: `Bearer ${bearer}` } });
    assert.equal(honest.status, 404, 'the session\'s own bearer reaches the job\'s statement');
});

/** The embeddings the composition's search is handed, the vectors' double: these lessons start it and send nothing. */
const EMBEDDINGS = { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' };

test('the composition refuses an admission ticket\'s key absent or short, and takes one of 32 bytes', () => {
    const start = (admissionTicketKey: unknown) => () => createCoreListeners({
        database: h.database, verifier: h.idp.verifier, terminator: h.idp.terminator, publicOrigins: CONFIGURED_ORIGINS,
        masker: h.masker, maskerCertificates: h.maskerCertificates, embeddings: EMBEDDINGS, admissionTicketKey: admissionTicketKey as Uint8Array, authorizationServer: h.authorizationServer,
        ownerKey: TEST_OWNER_KEY,
    });
    assert.throws(start(undefined), /admission ticket's key/);
    assert.throws(start(new Uint8Array(31)), /admission ticket's key/);
    assert.doesNotThrow(start(new Uint8Array(32).fill(9)));
});

test('the composition refuses a deadline past the statements\' bound on the server, and takes a deadline at the bound or under it', () => {
    const start = (deadlineMs: number, statementTimeoutMs: number | null) => () => createCoreListeners({
        database: { ...h.database, statements: { ...h.database.statements, statementTimeoutMs } },
        verifier: h.idp.verifier, terminator: h.idp.terminator, deadlineMs, publicOrigins: CONFIGURED_ORIGINS,
        masker: h.masker, maskerCertificates: h.maskerCertificates, embeddings: EMBEDDINGS, admissionTicketKey: TEST_ADMISSION_TICKET_KEY, authorizationServer: h.authorizationServer,
        ownerKey: TEST_OWNER_KEY,
    });
    assert.throws(start(20_001, 20_000), /past its statements' bound on the server/);
    assert.throws(start(2_000, 1_000), /past its statements' bound on the server/);
    for (const [deadline, bound] of [[20_000, 20_000], [1_000, 20_000], [60_000, null]] as const) assert.doesNotThrow(start(deadline, bound));
});
