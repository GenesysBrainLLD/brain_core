// The sealed ingest under an API key, and the publication to the Space, whole: a key's envelope through the core's real boundary and the
// masker's real server on mTLS, to the queue and the worker, on the world of the sealed suites (testing/world.ts). What each holds: the key's
// form of the route at the session's cost; its refusals before anything is written; its namespace, its app's or its end user's, in the
// operation's fingerprint; a memory id of the reserved form refused through the route; the publication in F, refused for an end user, and on
// the rows its document's version writes -- the document's own and its records', the version its stages write --, read through the stores'
// reads by the Space's members and by nobody the read rule or the read gate refuses; the limits per client before the masker's call; and
// who called on the line of every sealed route a key takes.
//
// Needs a server, as the suites of services/core/src/repositories/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { delegatedNamespace, spacePublicationOf, type MemoryReader } from '../../packages/kernel-authorization/src/index.ts';
import { envelopeProof, generateClientKey, generateReplyKey, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { READ_CONE_WRITE } from '../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { CREDENTIAL_LIMITS } from '../../services/core/src/http/credentialLimits.ts';
import { decideSpaces } from '../../services/core/src/http/readGate.ts';
import { spacePublicationFor } from '../../services/core/src/ingest/contract.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { servedDeclaration } from '../../services/core/src/http/surface.ts';
import { readSearchFactsUnderSession } from '../../services/core/src/repositories/spaceReadFacts.ts';
import { PAGE_ROWS_MOST, readDocuments, readPassages, readTraversal, type Page } from '../../services/core/src/repositories/storeReads.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { newMemoryId, PROJECT, SEARCH_TARGET, sealedWorld, SPACE, SUBJECT, toolTarget, type SealedWorld } from './testing/world.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP, type Attempt } from '../../packages/model-client/src/testing/transport.ts';

const WAITS = { timeout: 60_000 };
const DOUBLE = { names: [{ surface: 'Zorabel Nuvvik', category: 'person' as const }], types: { 'zorabel nuvvik': 'PERSON' as const } };
const CONTENT = 'Met Zorabel Nuvvik at the office.';

const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

/** What a refused write may not move: the jobs, the ids bound, the identities, the namespaces and the rows. */
async function heldOf(world: SealedWorld) {
    const sql = world.h.scratch.sql;
    return {
        jobs: (await sql<Array<{ job_id: string }>>`SELECT job_id FROM core.ingest_jobs ORDER BY job_id`).map((r) => r.job_id),
        bound: (await sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memory_ids ORDER BY memory_id`).map((r) => r.memory_id),
        identities: Number((await sql`SELECT count(*)::int AS n FROM core.entity_identity`)[0]!.n),
        namespaces: (await sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces ORDER BY ns`).map((r) => r.ns),
        rows: Number((await sql`SELECT count(*)::int AS n FROM core.memories`)[0]!.n),
    };
}

/** A job as its row names whose it is: its actor and the namespace it writes in. */
async function jobOf(world: SealedWorld, jobId: string | undefined) {
    const [row] = await world.h.scratch.sql<Array<{ actor_kind: string; actor_id: string; owner_kind: string; owner_id: string; publish: boolean | null }>>`
        SELECT actor_kind, actor_id, owner_kind, owner_id, (request -> 'publishToSpace')::text::boolean AS publish FROM core.ingest_jobs WHERE job_id = ${jobId ?? ''}`;
    return row === undefined ? null : { ...row };
}

test('a key\'s ingest on the real route: 202, its job its lineage\'s in its app\'s namespace, at a session\'s cost -- 2 statements, 4 round trips and one call to the masker; asked again past the envelope\'s life, 1 statement, 2 round trips and the fingerprint\'s call', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    // A first request opens the connections the pool keeps; the one after is counted on them.
    assert.equal((await world.ingest(key, CONTENT)).status, 202);
    const relay = world.h.relay!;
    const before = relay.counts();
    world.h.log.clear();
    const calls = { ...world.calls };
    const idempotencyKey = randomUUID();
    const memoryId = newMemoryId();
    const first = await world.ingest(key, CONTENT, { memoryId, idempotencyKey });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const after = relay.counts();
    assert.deepEqual({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: statements(world).length, mask: world.calls.mask - calls.mask, fingerprint: world.calls.fingerprint - calls.fingerprint },
        { connections: 0, roundTrips: 4, statements: 2, mask: 1, fingerprint: 0 }, statements(world).join('\n---\n'));
    // The key, its client's key and the facts in the statement there is anyway; the job off the key's row in the second.
    assert.match(statements(world)[0]!, /"api_keys"/);
    assert.match(statements(world)[0]!, /"client_key_jwk"/);
    assert.match(statements(world)[1]!, /INSERT INTO core\.ingest_jobs/);
    assert.deepEqual(await jobOf(world, first.body.jobId), { actor_kind: 'api_key', actor_id: key.written.lineageId, owner_kind: 'app', owner_id: key.written.appId, publish: null });
    // The retry, past the envelope's life: resealed, under the same key.
    world.h.clock.advance(61_000);
    const nerCalls = world.ner.calls.length;
    const beforeRetry = relay.counts();
    world.h.log.clear();
    const callsBefore = { ...world.calls };
    const retry = await world.ingest(key, CONTENT, { memoryId, idempotencyKey });
    assert.deepEqual(retry.body, { ...first.body, state: 'queued', repeated: true }, 'the first time\'s job, document and version');
    const afterRetry = relay.counts();
    assert.deepEqual({ connections: afterRetry.connections - beforeRetry.connections, roundTrips: afterRetry.roundTrips - beforeRetry.roundTrips, statements: statements(world).length, mask: world.calls.mask - callsBefore.mask, fingerprint: world.calls.fingerprint - callsBefore.fingerprint, ner: world.ner.calls.length - nerCalls },
        { connections: 0, roundTrips: 2, statements: 1, mask: 0, fingerprint: 1, ner: 0 });
});

test('a key\'s refusals on the real route, each before anything is written and with no call to the masker: a proof by another client\'s key, live or revoked -- the stolen bearer\'s mark before the key\'s state --, the key\'s kid signed by another, a key revoked, outside its Spaces, in a Space it only reads -- its next step said --, without the ingest, an end user outside her form, one no row of the key\'s app holds, an envelope of another credential; the honest key\'s 202 the control', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    const session = await world.signIn();
    const thief = await generateClientKey();
    const revoked = await world.issueKey();
    await world.h.scratch.sql`UPDATE core.api_keys SET revoked_at = ${new Date(world.h.clock.now())} WHERE key_id = ${revoked.written.keyId}`;
    const elsewhere = await world.issueKey({ spaceIds: ['elsewhere'] });
    const reading = await world.issueKey({ spaceIds: ['elsewhere'], readSpaceIds: [SPACE] });
    const searching = await world.issueKey({ operations: ['search'] });
    const anotherApps = await world.endUser(await world.newApp());
    /** An envelope sealed for `sealer`, posted with `bearer`, signed with `signer`, under one operation's key. */
    const posted = async (bearer: string, signer: Parameters<SealedWorld['post']>[0]['key'], sealer = bearer, endUser?: string) => {
        const idempotencyKey = randomUUID();
        const envelope = await world.seal(sealer, { memoryId: newMemoryId(), content: CONTENT }, { idempotencyKey });
        return world.post({ bearer, envelope, idempotencyKey, ...(signer === undefined ? {} : { key: signer }), ...(endUser === undefined ? {} : { endUser }) });
    };
    const cases: ReadonlyArray<readonly [string, () => Promise<Awaited<ReturnType<SealedWorld['post']>>>, readonly [number, string, unknown], number]> = [
        ['a proof by another client\'s key', () => posted(key.bearer, thief), [401, 'unauthorized', { reason: 'client_proof_invalid' }], 1],
        ['the key\'s kid, signed by another', () => posted(key.bearer, { ...thief, thumbprint: key.key.thumbprint }), [401, 'unauthorized', { reason: 'client_proof_invalid' }], 1],
        ['a key revoked, by another client\'s key', () => posted(revoked.bearer, thief), [401, 'unauthorized', { reason: 'client_proof_invalid' }], 1],
        ['a key revoked', () => posted(revoked.bearer, revoked.key), [401, 'unauthorized', { reason: 'no_live_key' }], 1],
        ['a key outside its Spaces', () => posted(elsewhere.bearer, elsewhere.key), [403, 'not_a_member', { refusal: 'not_a_member' }], 1],
        ['a key in a Space it only reads', () => posted(reading.bearer, reading.key), [403, 'not_a_member', { refusal: 'not_a_member' }], 1],
        ['a key without the ingest', () => posted(searching.bearer, searching.key), [403, 'operation_not_permitted', { refusal: 'operation_not_permitted' }], 1],
        ['an end user outside her form', () => posted(key.bearer, key.key, key.bearer, 'an end user'), [400, 'invalid_request', { refusal: 'malformed_end_user' }], 0],
        ['an end user\'s name', () => posted(key.bearer, key.key, key.bearer, 'tessa.coppervale'), [400, 'invalid_request', { refusal: 'malformed_end_user' }], 0],
        ['an end user of the form no one minted', () => posted(key.bearer, key.key, key.bearer, `eu_${'0d'.repeat(12)}`), [404, 'end_user_not_found', { refusal: 'end_user_not_found' }], 1],
        ['another app\'s end user', () => posted(key.bearer, key.key, key.bearer, anotherApps), [404, 'end_user_not_found', { refusal: 'end_user_not_found' }], 1],
        ['an envelope of another credential', () => posted(key.bearer, key.key, session.bearer), [400, 'session_mismatch', { refusal: 'session_mismatch' }], 0],
    ];
    for (const [what, send, [status, code, outcome], sent] of cases) {
        const before = await heldOf(world);
        const calls = { ...world.calls };
        world.h.log.clear();
        const answer = await send();
        assert.deepEqual([answer.status, answer.body.code], [status, code], `${what}: ${JSON.stringify(answer.body)}`);
        for (const [field, value] of Object.entries(outcome as Record<string, unknown>)) assert.equal((answer.outcome as Record<string, unknown> | undefined)?.[field], value, `${what}: ${JSON.stringify(answer.outcome)}`);
        assert.equal(statements(world).length, sent, `${what}: ${statements(world).join('\n---\n')}`);
        assert.deepEqual([world.calls.mask - calls.mask, world.calls.fingerprint - calls.fingerprint], [0, 0], `${what}: no call to the masker`);
        assert.deepEqual(await heldOf(world), before, `${what}: nothing written`);
    }
    // The next step says itself where the Space is one the key only reads, the same code and a constant that names no Space; not where it is neither.
    assert.equal(((await posted(reading.bearer, reading.key)).body as { detail?: string }).detail, READ_CONE_WRITE);
    assert.equal(((await posted(elsewhere.bearer, elsewhere.key)).body as { detail?: string }).detail, undefined);
    const honest = await world.ingest(key, CONTENT);
    assert.equal(honest.status, 202, JSON.stringify(honest.body));
});

test('an end user under a key: its namespace the app\'s and the end user\'s; the same Idempotency-Key for another end user, or for the app itself, is another request, 422; for the same end user, the first time\'s job', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    const idempotencyKey = randomUUID();
    const memoryId = newMemoryId();
    const [endUser, another] = [await world.endUser(), await world.endUser()];
    const first = await world.ingest(key, CONTENT, { memoryId, idempotencyKey, endUser });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(await jobOf(world, first.body.jobId), { actor_kind: 'api_key', actor_id: key.written.lineageId, owner_kind: 'app_end_user', owner_id: `${key.written.appId}/${endUser}`, publish: null });
    for (const [what, other] of [['another end user', another], ['the app itself', undefined]] as const) {
        const asked = await world.ingest(key, CONTENT, { memoryId, idempotencyKey, ...(other === undefined ? {} : { endUser: other }) });
        assert.deepEqual([asked.status, asked.body.code], [422, 'idempotency_key_reused'], `${what}: ${JSON.stringify(asked.body)}`);
    }
    const again = await world.ingest(key, CONTENT, { memoryId, idempotencyKey, endUser });
    assert.deepEqual(again.body, { ...first.body, state: 'queued', repeated: true });
});

test('a memory id of the reserved form through the route with a key: 400 memory_id_reserved, refused by the masker before the model, nothing written; one of a client\'s form admitted', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    for (const memoryId of [`8${'0'.repeat(31)}`, 'f'.repeat(32)]) {
        const before = await heldOf(world);
        const asked = world.ner.calls.length;
        const raw = await world.ingest(key, CONTENT, { memoryId });
        assert.deepEqual([raw.status, raw.body.code, raw.outcome], [400, 'memory_id_reserved', { refusal: 'memory_id_reserved' }], `${memoryId}: ${JSON.stringify(raw.body)}`);
        assert.equal(world.ner.calls.length, asked, `${memoryId}: refused before the model read a word`);
        assert.deepEqual(await heldOf(world), before, `${memoryId}: nothing of it written`);
    }
    const own = await world.ingest(key, CONTENT, { memoryId: `7${'f'.repeat(31)}` });
    assert.equal(own.status, 202, JSON.stringify(own.body));
});

test('the publication is in F: the same Idempotency-Key with the other choice is another request, 422, and false is the same as none; carried to the job; under an end user, 400 publication_unrepresentable and nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    const idempotencyKey = randomUUID();
    const memoryId = newMemoryId();
    const published = await world.ingest(key, CONTENT, { memoryId, idempotencyKey, publishToSpace: true });
    assert.equal(published.status, 202, JSON.stringify(published.body));
    assert.equal((await jobOf(world, published.body.jobId))?.publish, true, 'the job holds the option');
    for (const publishToSpace of [undefined, false]) {
        const other = await world.ingest(key, CONTENT, { memoryId, idempotencyKey, ...(publishToSpace === undefined ? {} : { publishToSpace }) });
        assert.deepEqual([other.status, other.body.code], [422, 'idempotency_key_reused'], `${publishToSpace}: ${JSON.stringify(other.body)}`);
    }
    // false is none: the operation asked with false, then with none, is one request; with true, another.
    const plainKey = randomUUID();
    const plainId = newMemoryId();
    const withFalse = await world.ingest(key, CONTENT, { memoryId: plainId, idempotencyKey: plainKey, publishToSpace: false });
    assert.equal(withFalse.status, 202, JSON.stringify(withFalse.body));
    assert.equal((await jobOf(world, withFalse.body.jobId))?.publish, null, 'false is held as none');
    const withNone = await world.ingest(key, CONTENT, { memoryId: plainId, idempotencyKey: plainKey });
    assert.deepEqual(withNone.body, { ...withFalse.body, state: 'queued', repeated: true });
    const withTrue = await world.ingest(key, CONTENT, { memoryId: plainId, idempotencyKey: plainKey, publishToSpace: true });
    assert.deepEqual([withTrue.status, withTrue.body.code], [422, 'idempotency_key_reused']);
    // An end user's family no publication the read rule reads can name: refused at the door, after the masker's call, before any write.
    const before = await heldOf(world);
    const endUser = await world.endUser();
    const refused = await world.ingest(key, CONTENT, { endUser, publishToSpace: true });
    assert.deepEqual([refused.status, refused.body.code, (refused.body as { issues?: unknown }).issues, refused.outcome],
        [400, 'invalid_request', [{ path: '/publishToSpace', code: 'publication_unrepresentable' }], { refusal: 'publication_unrepresentable' }], JSON.stringify(refused.body));
    assert.deepEqual(await heldOf(world), before, 'nothing written');
    const unpublished = await world.ingest(key, CONTENT, { endUser });
    assert.equal(unpublished.status, 202, `the control, the same end user unpublished: ${JSON.stringify(unpublished.body)}`);
});

/** A section's records, one event on its first passage, its participant the first person the section names: a record a reader reaches through its participants. */
const naming = () => providerDouble((sent: Attempt) => {
    if (!sent.caller.startsWith(RECORDS_CALLER)) return stageAnswer(sent.caller);
    const [, ordinal = '1', text = ''] = /<passage ordinal="(\d+)"[^>]*>\n([\s\S]*?)\n<\/passage>/.exec(sent.prompt) ?? [];
    const person = /\[PERSON_[0-9a-f]{16}\]/.exec(text)?.[0];
    const participants = person === undefined ? [] : [{ tag: person, role: 'attendee', from: null, to: null }];
    return { text: JSON.stringify({ records: [{ ...STAGE_RECORD, passage: Number(ordinal), participants }], passages: [] }) };
});

/** A key's writes' documents, each a memory's document of one page by its memory id: its row's owner and publication, and its records'. */
async function documentsOf(world: SealedWorld) {
    const sql = world.h.scratch.sql;
    const documents = await sql<Array<{ document_id: string; source_doc: string; owner_kind: string; owner_id: string; space_publication: unknown }>>`
        SELECT document_id, source_doc, owner_kind, owner_id, space_publication FROM core.documents WHERE project_id = ${PROJECT} ORDER BY document_id`;
    const records = await sql<Array<{ memory_id: string; document_id: string; owner_kind: string; owner_id: string; space_publication: unknown }>>`
        SELECT memory_id, document_id, owner_kind, owner_id, space_publication FROM core.memories WHERE project_id = ${PROJECT} ORDER BY memory_id`;
    const of = (memoryId: string) => {
        const document = documents.find((d) => d.source_doc === `mem_${memoryId}`)!;
        return { ...document, records: records.filter((r) => r.document_id === document.document_id) };
    };
    return { documents, records, of };
}

/** A read's rows, which one page holds whole. */
const whole = <T>(page: Page<T, unknown>): T[] => {
    assert.equal(page.next, null, 'one page holds the rows');
    return page.rows;
};

/**
 * What a reader reads of these documents through the stores' reads under the read rule (services/core/src/repositories/storeReads.ts):
 * the documents' rows, their passages' documents, and the records a graph's traversal from each identity they list reaches.
 */
async function readBy(world: SealedWorld, reader: MemoryReader, documentIds: readonly string[], records: readonly string[]) {
    const read = { reader, scope: { projectId: PROJECT, clusterIds: [SPACE] } };
    const db = world.h.database.db;
    const unique = (ids: readonly string[]) => [...new Set(ids)].sort();
    const listed = await world.h.scratch.sql<Array<{ participant: string }>>`SELECT DISTINCT participant FROM core.record_participants
        WHERE project_id = ${PROJECT} AND memory_id = ANY(${[...records]})`;
    const reached: string[] = [];
    for (const { participant } of listed) {
        const { rows } = await readTraversal(db, { ...read, start: participant, depth: 1, cap: PAGE_ROWS_MOST, participants: 1 });
        reached.push(...rows.map((row) => row.memoryId).filter((memoryId) => records.includes(memoryId)));
    }
    return {
        documents: unique(whole(await readDocuments(db, { ...read, documentIds, take: { rows: PAGE_ROWS_MOST } })).map((row) => row.documentId)),
        passages: unique(whole(await readPassages(db, { ...read, documentIds, take: { rows: PAGE_ROWS_MOST } })).map((row) => row.documentId)),
        records: unique(reached),
    };
}

test('a key\'s document published to its Space: its row and every record of its version stamped with the publication the read rule parses, read through the stores\' reads by the Space\'s members, by its writer\'s app and by a key whose read cone names the Space, never by another app\'s key of none nor by a subject the read gate refuses; unpublished, its app\'s alone', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    const otherApp = await world.newApp();
    const published = await world.ingest(key, CONTENT, { publishToSpace: true });
    const kept = await world.ingest(key, 'Met Zorabel Nuvvik again, in private.');
    assert.deepEqual([published.status, kept.status], [202, 202], JSON.stringify([published.body, kept.body]));
    const worker = await world.worker(t, { models: { transport: naming(), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const endings = await worker.settled();
    assert.deepEqual(endings.map((ended) => ended.state), Array.from({ length: 6 }, () => 'succeeded'), JSON.stringify(endings));
    const { records, of } = await documentsOf(world);
    const [mine, theirs] = [of(published.memoryId), of(kept.memoryId)];
    const publication = spacePublicationFor({ projectId: PROJECT, clusterId: SPACE }, { kind: 'app', id: key.written.appId }, mine.document_id);
    assert.ok(publication !== null);
    assert.deepEqual(mine.space_publication, publication, 'the document\'s row, its id its family as the read rule asks');
    assert.equal(theirs.space_publication, null);
    assert.ok(mine.records.length > 0 && theirs.records.length > 0, JSON.stringify(records));
    for (const row of mine.records) {
        assert.deepEqual(row.space_publication, spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: key.written.appId, memoryId: row.memory_id, sourceDigest: publication.sourceDigest }), row.memory_id);
    }
    for (const row of theirs.records) assert.equal(row.space_publication, null, row.memory_id);
    for (const row of [mine, theirs, ...records]) assert.deepEqual([row.owner_kind, row.owner_id], ['app', key.written.appId]);
    // Each reader through the stores' reads, the read rule in their WHERE and the kernel's rule on every row (storeReads.ts).
    const ids = [mine.document_id, theirs.document_id];
    const recordIds = records.map((row) => row.memory_id);
    const own = (document: typeof mine) => document.records.map((row) => row.memory_id);
    const seen = (documents: ReadonlyArray<typeof mine>) => ({
        documents: documents.map((d) => d.document_id).sort(), passages: documents.map((d) => d.document_id).sort(), records: documents.flatMap(own).sort(),
    });
    assert.deepEqual(await readBy(world, { kind: 'subject', subject: SUBJECT }, ids, recordIds), seen([mine]), 'the Space\'s member: the published document, not the kept one');
    const writing = { spaceIds: [SPACE], readSpaceIds: [], readClear: 'forbidden' } as const;
    assert.deepEqual(await readBy(world, delegatedNamespace({ kind: 'app', id: key.written.appId }, writing), ids, recordIds), seen([mine, theirs]), 'its app: both, as its own');
    assert.deepEqual(await readBy(world, delegatedNamespace({ kind: 'app', id: otherApp }, writing), ids, recordIds), seen([]), 'another app\'s key of no read cone: none, its own rows alone');
    assert.deepEqual(await readBy(world, delegatedNamespace({ kind: 'app', id: otherApp }, { ...writing, readSpaceIds: [SPACE] }), ids, recordIds), seen([mine]),
        'another app\'s key whose read cone names the Space: the published document, never the kept one');
    // Who reads in the Space is the read gate's, before the rule: the member is admitted, a subject outside it refused.
    const gate = async (subject: string) => {
        const { bearer } = await world.signIn(subject);
        const read = await readSearchFactsUnderSession(world.h.database.db, { projectId: PROJECT }, { tokenHash: bearerSecretHash(bearer), at: world.h.clock.now(), thumbprint: null });
        assert.ok(read.session !== null);
        const decided = decideSpaces({ facts: read.facts, candidates: read.carry.view, caller: { kind: 'subject', subject } }, [SPACE]);
        return decided.admitted ? 'admitted' : decided.answer.body.code;
    };
    assert.deepEqual([await gate(SUBJECT), await gate('stranger')], ['admitted', 'not_a_member']);
});

test('a published document written again under its publication replaces its version whole, the publication the same whatever its write; written again unpublished, that write is refused, publication_changed, and the version published stays, read by the Space\'s members', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey();
    const memoryId = newMemoryId();
    const worker = await world.worker(t, { models: { transport: naming(), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const versionOf = async () => {
        const document = (await documentsOf(world)).of(memoryId);
        const passages = await world.h.scratch.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.passages WHERE document_id = ${document.document_id} ORDER BY ordinal`;
        return { ...document, passages: passages.map((p) => p.tier3_ns) };
    };
    assert.equal((await world.ingest(key, CONTENT, { memoryId, publishToSpace: true })).status, 202);
    await worker.ended(3);
    const first = await versionOf();
    assert.ok(first.space_publication !== null && first.records.length > 0 && first.records.every((row) => row.space_publication !== null), JSON.stringify(first));
    assert.equal((await world.ingest(key, 'Met Zorabel Nuvvik at the office, once more.', { memoryId, publishToSpace: true })).status, 202);
    await worker.ended(6);
    assert.deepEqual(worker.endings.map((e) => e.state), Array.from({ length: 6 }, () => 'succeeded'), JSON.stringify(worker.endings));
    const second = await versionOf();
    assert.deepEqual(second.space_publication, first.space_publication, 'the same publication on the rewrite');
    const digestOf = (publication: unknown) => (publication as { sourceDigest: string }).sourceDigest;
    assert.deepEqual(second.records.map((row) => digestOf(row.space_publication)), first.records.map((row) => digestOf(row.space_publication)), 'its records\' too');
    assert.notDeepEqual(second.passages, first.passages, 'the version the second write\'s');
    // Written again unpublished: a document's publication is its first version's, so the write is refused at its version's first stage.
    assert.equal((await world.ingest(key, 'Met Zorabel Nuvvik, in private this time.', { memoryId })).status, 202);
    await worker.ended(7);
    assert.deepEqual(worker.endings.slice(6).map((e) => [e.state, e.outcome]), [['refused', { reason: 'publication_changed' }]], JSON.stringify(worker.endings));
    const third = await versionOf();
    assert.deepEqual([third.space_publication, third.passages], [second.space_publication, second.passages], 'the version published as it was');
    const records = third.records.map((row) => row.memory_id);
    const all = { documents: [third.document_id], passages: [third.document_id], records: [...records].sort() };
    assert.deepEqual(await readBy(world, { kind: 'subject', subject: SUBJECT }, [third.document_id], records), all, 'the Space\'s member reads it, published');
    assert.deepEqual(await readBy(world, delegatedNamespace({ kind: 'app', id: key.written.appId }, { spaceIds: [SPACE], readSpaceIds: [], readClear: 'forbidden' }), [third.document_id], records), all,
        'its app, as its own');
});

test('the limits per client on the sealed route: past its burst a client is 429 with Retry-After, once its proof verified and before any call to the masker; a proof that does not verify spends nothing of it; a session\'s bucket is its own; the clock gives a token back', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE, limits: { ...CREDENTIAL_LIMITS, sealed_ingest: { burst: 2, perSecond: 1 } } });
    const key = await world.issueKey();
    const thief = await generateClientKey();
    for (let n = 0; n < 3; n++) {
        const idempotencyKey = randomUUID();
        const stolen = await world.post({ bearer: key.bearer, envelope: await world.seal(key.bearer, { memoryId: newMemoryId(), content: CONTENT }, { idempotencyKey }), idempotencyKey, key: thief });
        assert.deepEqual([stolen.status, stolen.outcome], [401, { reason: 'client_proof_invalid' }], `a thief's proof ${n + 1}`);
    }
    for (let n = 0; n < 2; n++) assert.equal((await world.ingest(key, CONTENT)).status, 202, `the burst's ${n + 1}`);
    const calls = { ...world.calls };
    const before = await heldOf(world);
    world.h.log.clear();
    const limited = await world.ingest(key, CONTENT);
    assert.deepEqual([limited.status, limited.body.code, limited.headers.get('retry-after'), limited.outcome], [429, 'rate_limited', '1', { reason: 'rate_limited' }]);
    assert.deepEqual([world.calls.mask - calls.mask, statements(world).length], [0, 1], 'the first statement read, no call to the masker');
    assert.deepEqual(await heldOf(world), before, 'nothing written');
    const session = await world.signIn();
    assert.equal((await world.ingest(session, CONTENT)).status, 202, 'a session\'s bucket is its own');
    world.h.clock.advance(1_000);
    assert.equal((await world.ingest(key, CONTENT)).status, 202, 'a token back after a second');
});

// @lesson -- red with the app's rate taken out of either sealed path (sealedIngestRoute.ts, after its class; sealedRead.ts, after the search's):
// a key's sealed ingest or search passes its app's requests a minute.
test('an app\'s rate on the sealed routes: two keys of an app at 2 a minute, an ingest and a search through, then either 429 with Retry-After after the first statement and before any call to the masker; another app\'s key goes on', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE, limits: CREDENTIAL_LIMITS });
    const [a, b] = [await world.issueKey(), await world.issueKey()];
    await world.h.scratch.sql`UPDATE core.apps SET requests_per_minute = 2 WHERE app_id = ${a.written.appId}`;
    const search = async (asker: typeof a) => {
        const replyKey = await generateReplyKey();
        const envelope = await world.seal(asker.bearer, { question: 'Zorabel Nuvvik', spaces: [SPACE] }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: 'masked' } });
        return world.post({ bearer: asker.bearer, envelope, proof: await envelopeProof(asker.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET }), target: SEARCH_TARGET, idempotencyKey: null });
    };
    assert.equal((await world.ingest(a, CONTENT)).status, 202);
    assert.equal((await search(b)).status, 200);
    for (const [what, asked] of [['an ingest', () => world.ingest(b, CONTENT)], ['a search', () => search(a)]] as const) {
        const calls = { ...world.calls };
        world.h.log.clear();
        const limited = await asked();
        assert.deepEqual([limited.status, limited.body.code, limited.headers.get('retry-after')], [429, 'rate_limited', '30'], what);
        assert.deepEqual([world.calls.mask - calls.mask, statements(world).length], [0, 1], `${what}: the first statement read, no call to the masker`);
    }
    const other = await world.issueKey({ appId: await world.newApp() });
    assert.equal((await world.ingest(other, CONTENT)).status, 202, 'another app\'s key');
});

/** Each sealed route a key takes, as a client asks it. */
const SEALED: Readonly<Record<string, (world: SealedWorld, by: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string) => Promise<{ readonly status: number }>>> = {
    ingestMemory: (world, by) => world.ingest(by, CONTENT),
    search: (world, by) => sealedRead(world, by, 'search', SEARCH_TARGET, { question: 'Who signed?', spaces: [SPACE] }),
    sendMessage: async (world, by, conversationId) => (await world.chatted(by, conversationId, { text: 'Who signed?' }, { want: 'rows' })).answer,
    readHistory: async (world, by, conversationId) => (await world.history(by, conversationId, { consent: 'masked' })).answer,
    ...Object.fromEntries(([
        ['records', { type: 'agreement' }], ['unit_history', { record: [SPACE, 'r'] }], ['entity', { tag: 'Zorabel Nuvvik' }], ['read', { doc: `doc_${'1'.repeat(32)}`, page: 1 }],
        ['record_search', { query: 'Who signed?' }], ['private', { steps: [{ op: 'sum', values: ['1', '2'] }] }],
    ] as ReadonlyArray<readonly [OpenedToolName, Record<string, unknown>]>).map(([tool, payload]) =>
        [toolOperationId(tool), (world: SealedWorld, by: { readonly bearer: string; readonly key: KeyHeld }) => sealedRead(world, by, tool, toolTarget(tool), { spaces: [SPACE], ...payload })])),
};

/** A sealed read asked as its client asks it, its proof by `by`'s key. */
async function sealedRead(world: SealedWorld, by: { readonly bearer: string; readonly key: KeyHeld }, operation: 'search' | OpenedToolName, target: string, payload: Record<string, unknown>) {
    const envelope = await world.seal(by.bearer, payload, { operation, idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'masked' } });
    return world.post({ bearer: by.bearer, envelope, proof: await envelopeProof(by.key, envelope, { origin: ORIGIN, target }), target, idempotencyKey: null });
}

// @lesson -- red with the key a sealed route read told to no line (sealedIngestRoute.ts, underKey; sealedRead.ts, enter), or told before its
// client's proof verified: whoever runs the installation does not see that the key calls from an older release, or sees it call where a thief did.
test('@lesson the line of every sealed route a key takes names the key, by its id; a session\'s names no one; a key\'s bearer under a proof another client signed, its own kid or the key\'s, names no key', WAITS, async (t) => {
    const taking = (servedDeclaration().operations as Array<Record<string, unknown>>).filter((o) => o['x-gb-stability'] !== 'planned' && o['x-gb-sealed'] === true
        && (o.security as Array<Record<string, unknown>> | undefined ?? []).some((requirement) => 'apiKey' in requirement)).map((o) => String(o.operationId));
    assert.deepEqual(Object.keys(SEALED).sort(), taking.sort(), 'every sealed route a key takes');
    const world = await sealedWorld(t, { double: DOUBLE });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    const session = await world.signIn();
    const thief = await generateClientKey();
    const calledBy = () => {
        const line = world.h.lines.findLast((one) => one.message === 'http_answered');
        return [line?.operation, line?.caller];
    };
    for (const [who, by, caller] of [['a key', key, { key: key.written.keyId }], ['a session', session, undefined]] as const) {
        const conversationId = await world.conversation(by);
        for (const [operationId, asked] of Object.entries(SEALED)) {
            const { status } = await asked(world, by, conversationId);
            assert.ok(status !== 401, `${who}, ${operationId}: ${status}`);
            assert.deepEqual(calledBy(), [operationId, caller], `${who}, ${operationId}`);
        }
    }
    // A proof that says the key's kid, signed by another's: its first statement finds the key, and its signature says whose request it is not.
    const conversationId = await world.conversation(key);
    for (const [who, signer] of [['a bearer stolen', thief], ['a bearer stolen, under the key\'s kid', { ...thief, thumbprint: key.key.thumbprint }]] as const) {
        for (const [operationId, asked] of Object.entries(SEALED)) {
            assert.equal((await asked(world, { bearer: key.bearer, key: signer }, conversationId)).status, 401, `${who}, ${operationId}`);
            assert.deepEqual(calledBy(), [operationId, undefined], `${who}, ${operationId}`);
        }
    }
});
