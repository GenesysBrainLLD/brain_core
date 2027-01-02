// A person's erasure by her account, run by its runner (erasureRunner.ts, its account's step) on the real database: what she wrote as a writer
// gone -- her documents in every Space, with what was derived of them, her pages in flight, her jobs, her memory ids --, her id cleared where a
// row stays without her -- her requests, the types her writes created --, her documents' fences kept, which name no one, and nothing of another
// writer's changed; her rights in the project as they were. Her writes and her stages in flight meet it here, each held at its point by the
// lesson: none of them writes what it took. Her sign-ins and her token requests in flight are services/core/src/oauth/accountErasure.test.ts's.
// Every value is invented. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { TOKEN_ADMITTED_AGAIN_SECONDS_MAX } from '../../../../packages/auth-server/src/index.ts';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS, TICKET_LIFETIME_SECONDS } from '../http/server.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { closeAccount, takeAccountRows } from '../repositories/accountErasure.ts';
import { ERASURE_STEPS, stepsBefore } from '../repositories/erasureInventory.ts';
import { claimPersonErasure, ErasureLeaseLost, nextPersonErasureDue } from '../repositories/personErasureRecord.ts';
import { confirmErasure } from '../repositories/personErasures.ts';
import { askAsMember, type Asked } from '../repositories/personRequests.ts';
import { eraseDocument } from '../repositories/storeErasure.ts';
import { sessionProof } from '../repositories/testing/classesWorld.ts';
import { everyRow, standingIn } from '../repositories/testing/columnScan.ts';
import { answersHeld, held, heldAt } from '../repositories/testing/held.ts';
import { receiptTicketOf } from '../repositories/testing/maskedJob.ts';
import { insertCode, insertEdgeMcpToken, insertFlow, insertRefreshFamily, insertRefreshToken } from '../repositories/testing/edgeCredentials.ts';
import { deadLeft, itemsHolding, moreLike, statisticsHolding } from '../repositories/testing/residue.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { statementLog } from '../repositories/testing/statementLog.ts';
import {
    AT, admitted, claimed, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, markOf, reachedBy, receive, stageJob, stageKey, stageWorld, threadOf, throughStages, upkeepServed, writerRemoved,
    type Received, type StageKey, type StageWorld, type StageWrite,
} from '../repositories/testing/stageWorld.ts';
import { WRITER_PARTS, readWriterLeft, writerOf } from '../repositories/writerRows.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { createErasureRunner, type ErasureRunnerOptions } from './erasureRunner.ts';
import { INGEST_JOB_LEASE_MARGIN_MS } from './ingestWorker.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 120_000 };
/** A word her writes alone hold, as the words' index writes it, and one the member's alone hold. */
const [HER_WORD, THEIR_WORD] = ['zephyrhollow', 'quillmarsh'];
/** The entries of the vocabulary their writes show in clear, each the masker's MAC of one's words. */
const [HER_ENTRY, THEIR_ENTRY] = [`1${'Z'.repeat(20)}`, `1${'Q'.repeat(20)}`];
/** Past it, no write whose door admitted it before an instant is in flight: the edge's ticket's life, its request's, and what two clocks differ by. */
const WRITES_OVER_MS = TICKET_LIFETIME_SECONDS * 1_000 + REQUEST_LIFE_MS + INGEST_JOB_LEASE_MARGIN_MS;
/** Past it, no closure of a compromise is admitted under the key of a session over at an instant: the provider's token's life, its request's, and two clocks' difference. */
const SESSIONS_OVER_MS = TOKEN_ADMITTED_AGAIN_SECONDS_MAX * 1_000 + LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS + INGEST_JOB_LEASE_MARGIN_MS;
const START = AT.getTime() + 10_000;
/** The namespace of a write of hers that wrote no row. */
const RESERVED = 'be'.repeat(8);
/** The write a record of hers of no document names. */
const NOTED = '7c'.repeat(8);
/** What an account's erasure leaves of her subject in a project's rows and the deployment's: her membership, and the account it names. */
const HER_RIGHT = ['cluster_members.subject', 'users.subject'];

/** The masker's calls an account's erasure makes, its sessions' end alone: any other is the lesson's red. */
function maskerDouble() {
    let forgotten = 0;
    const none = async (): Promise<never> => { throw new Error('an account\'s erasure asks the masker for its sessions\' end alone'); };
    const masker: ErasureRunnerOptions['masker'] = {
        erasureHandles: none, erasureRewrite: none, erasureOthers: none, erasureReseal: none, identityClasses: none, identityStage: none, identityArchives: none,
        async erasureForget() {
            forgotten += 1;
            return { sessions: 0 };
        },
    };
    return { masker, forgotten: () => forgotten };
}

const runner = (t: TestContext, now: () => number, masker = maskerDouble().masker, leaseMs?: number) => {
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: s.db } as DatabaseHandle, masker, now, ...(leaseMs === undefined ? {} : { leaseMs }) });
    t.after(() => made.close());
    return made;
};

type Record = { step: number; attempts: number; last_failure: string | null; available_at: Date; closed: boolean; epoch: string | null; documents: number; finished: boolean; named: boolean; outcome: { accountDocuments?: number } | null };
const recordOf = async (projectId: string, erasureId: string): Promise<Record> => (await s.sql<Record[]>`SELECT step, attempts, last_failure, available_at, account_closed_at IS NOT NULL AS closed,
    account_epoch::text AS epoch, account_documents AS documents, finished_at IS NOT NULL AS finished, (account IS NOT NULL OR request_fingerprint IS NOT NULL) AS named, outcome
    FROM core.person_erasures WHERE project_id = ${projectId} AND erasure_id = ${erasureId}`)[0]!;

let erasures = 0;
/** The erasure of `account` confirmed by the project's owner at `at`: its id. */
async function confirmed(w: StageWorld, account: string, at = AT.getTime() + 3_000): Promise<string> {
    const erasureId = `era_${String(++erasures).padStart(32, '0')}`;
    const proof = await sessionProof(s, w.owner, 'admin', AT.getTime());
    const written = await confirmErasure(s.db, proof, { projectId: w.projectId, erasureId, identity: null, account, at, operation: { keyDigest: erasureId.slice(4).padEnd(64, '0'), fingerprint: 'f'.repeat(64) } }, TEST_CHANGE_OWNERS);
    assert.deepEqual([written.refused, written.created], [null, erasureId]);
    return erasureId;
}

/** A write of `by`'s writer taken through its three stages to its commit. */
async function remembered(by: StageWorld, write: StageWrite): Promise<Received> {
    const received = await receive(s, by, write);
    const doubles = laterDoubles([]);
    const three = await throughStages(s, by, received, 3, doubles);
    assert.equal((await runStageThree(laterPorts(by, s.db, doubles), three)).kind, 'committed');
    return received;
}

/**
 * A type a write of `kind` and `id`, the document `documentId`, created, its description, its field's and its field's default as a stage wrote them of that
 * document, `said`, with the unit that counts `entry` of them; the records of `named` made of it.
 */
async function created(w: StageWorld, name: string, kind: 'subject' | 'app', id: string, documentId: string, named: string | null, said = 'TEST A type a stage created.', entry = THEIR_ENTRY): Promise<void> {
    const fields = [{ name: 'label', type: 'string', description: said, required: false, default: said }, { name: 'since', type: 'date', description: said, required: true, default: '1987-05-04' }];
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, period, succession, subject, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${w.projectId}, ${name}, 1, 'auto', ${said}, ${s.sql.json(fields)}, '[]', NULL, 'each', '[]',
            ${kind}, ${id}, ${documentId}, ${kind === 'subject' ? 'person' : id})`;
    await s.sql`INSERT INTO core.vocabulary_units (project_id, type_name, type_version, entries) VALUES (${w.projectId}, ${name}, 1, ARRAY[${entry}]::text[])`;
    if (named !== null) {
        const moved = await s.sql`UPDATE core.memories m SET memory_type = ${name}, type_version = 1, type_id = t.type_id, unit_key = NULL FROM core.record_types t
            WHERE t.project_id = ${w.projectId} AND t.type_name = ${name} AND m.project_id = t.project_id AND m.document_id = ${named} RETURNING 1`;
        assert.equal(moved.length, 1, 'the control: a record of the type');
    }
}

/**
 * A project two members write in, and an app. Hers: a memory published with its record, one in another Space, a page that waits for its second, a memory deleted
 * before, its fence left, a job of no row; two requests, the second of her account; two types, one the member's record names; a conversation. The member's and
 * the app's: a memory and a conversation each, in the member's two turns that name her as who sent them.
 */
async function written() {
    const w = await stageWorld(s);
    const annex = { ...w, clusterId: 'annex' };
    await searchWorld(s).space(w.projectId, annex.clusterId);
    await searchWorld(s).member(w.projectId, annex.clusterId, w.writer);
    const member: StageWorld = { ...w, writer: w.member };
    const key = await stageKey(s, w);
    const theirs = await remembered(member, { content: `TEST The ${THEIR_WORD} ledger closes in March.`, publish: true, vocabulary: [THEIR_ENTRY] });
    const apps = await remembered(w, { content: `TEST The app filed the ${THEIR_WORD} invoice.`, key });
    const hers = await remembered(w, { content: `TEST I was born in ${HER_WORD} and I fear heights.`, publish: true, vocabulary: [HER_ENTRY] });
    const elsewhere = await receive(s, annex, { content: `TEST My sister still lives in ${HER_WORD}.` });
    assert.equal((await runStageOne(firstPorts(annex, s.db, embedder()), (await claimed(s, [stageJob(elsewhere, 1)]))[0]!)).kind, 'committed');
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    const deleted = await receive(s, w, { content: `TEST I once owned a boat in ${HER_WORD}.` });
    assert.equal((await eraseDocument(s.db, { projectId: w.projectId, documentId: deleted.documentId })).erased, true);
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    // A record of hers of no document, as no route writes one, and the write it names.
    await s.sql.begin(async (q) => {
        await q`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${NOTED}, 'family', ${w.clusterId}, ${'7c'.repeat(16)}, '{}')`;
        await q`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns) VALUES (${w.projectId}, ${w.clusterId}, ${'7c'.repeat(16)}, 'subject', ${w.writer}, 'generic',
            ${`TEST A note of ${HER_WORD}, of no document.`}, ${NOTED})`;
    });
    const held = await receive(s, w, { content: `TEST My diary of ${HER_WORD}, page one.`, page: { sourceDoc: `pdf_${'a'.repeat(16)}`, number: 1, version: '5e'.repeat(16), pages: '1-2' } });
    // A namespace reserved for a write of hers under the id of one, as a job swept since left it: no row names it, and its dictionary seals what she wrote.
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${RESERVED}, 'family', ${w.clusterId}, ${hers.memoryId}, '{}')`;
    await s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext) SELECT project_id, ${RESERVED}, 1, 1, cluster_id, ${hers.memoryId}, ciphertext
        FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} AND memory_id = ${hers.memoryId} LIMIT 1`;
    await created(w, 'test_shared', 'subject', w.writer, hers.documentId, theirs.documentId, `TEST What I remember of my years in ${HER_WORD}.`, HER_ENTRY);
    await created(w, 'test_unused', 'subject', w.writer, hers.documentId, null);
    await created(w, 'test_app', 'app', key.appId, apps.documentId, apps.documentId);
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${'a1'.repeat(8)}, 'name', 'PERSON', ${'a1'.repeat(32)})`;
    const ask = async (subject: string, requestId: string, asked: Asked) => {
        const { made } = await askAsMember(s.db, await sessionProof(s, subject, 'data', AT.getTime()), { projectId: w.projectId, requestId, asked, at: AT.getTime() + 2_000 });
        assert.equal(made?.requestId, requestId);
    };
    await ask(w.writer, `req_${'1'.repeat(24)}`, { kind: 'erasure', identity: 'a1'.repeat(8), other: null });
    await ask(w.writer, `req_${'2'.repeat(24)}`, { kind: 'account', identity: null, other: null });
    await ask(w.member, `req_${'3'.repeat(24)}`, { kind: 'account', identity: null, other: null });
    const entries = (entry: string) => ({ row: { entries: [entry] } });
    const spoken = await threadOf(s, w, { kind: 'subject', id: w.writer }, [
        { text: `TEST I was born in ${HER_WORD}.`, answer: `TEST You were born in ${HER_WORD}.`, ...entries(HER_ENTRY) }, { text: `TEST And my ${HER_WORD} papers?`, ...entries(HER_ENTRY) }]);
    const beside = await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: `TEST The ${THEIR_WORD} ledger?`, answer: `TEST The ${THEIR_WORD} ledger closes in March.`, ...entries(THEIR_ENTRY) },
        { text: `TEST I said so in ${HER_WORD}.`, answer: `TEST So you said in ${HER_WORD}.`, by: w.writer }, { text: `TEST And my ${HER_WORD} rent?`, by: w.writer },
        { text: `TEST Is ${THEIR_WORD} paid?`, ...entries(THEIR_ENTRY) }]);
    await threadOf(s, w, { kind: 'app', id: key.appId, key }, [{ text: `TEST The app's ${THEIR_WORD} order?`, answer: 'TEST Sent.' }]);
    return { w, annex, member, key, hers, elsewhere, held, theirs, apps, spoken, beside };
}

/**
 * The tables whose rows an account's erasure changes for what they count or derive, or hand on, never for whom: the counts, the asks, the mark of what
 * was asked, and the deletion counters of the Spaces it took from (writerRows.ts).
 */
const DERIVED = new Set(['vocabulary_counts', 'vocabulary_parts', 'identity_steps', 'person_erasures', 'upkeep_asks', 'deletion_counters']);

// @lesson -- red with any of the parts out of its list (writerRows.ts, WRITER_PARTS): her rows of that table left; red with a fence that names its
// source's writer (storeErasure.ts, deleteSource): her subject left on it; and red with a type that stays kept with the text her document gave it (createdTypes.ts,
// withdrawUnnamed, kept): what she said of herself, in no tag, in its description, a field's or a default.
test('an erasure by her account takes all she wrote, in every Space, and nothing another wrote: her documents and what was derived of them, her pages in flight, her jobs and memory ids, her conversations with their threads and the turns she sent; her requests and the types she created stay without her, her documents\' fences naming no one, her membership as it was', WAITS, async (t) => {
    const { w, hers, elsewhere, held, theirs, spoken, beside } = await written();
    const before = await everyRow(s, w.projectId);
    const stood = await standingIn(s, [w.writer], w.projectId);
    for (const column of ['documents.owner_id', 'memories.owner_id', 'ingest_jobs.owner_id', 'memory_ids.owner_id', 'person_requests.owner_id', 'record_types.created_by',
        'vocabulary_units.audience_owner_id', 'vocabulary_parts.owner_id', 'vocabulary_counts.owner_id', 'passage_lexicon.owner_id', 'conversations.owner_id', 'conversations.actor_id',
        'conversation_messages.actor_id']) assert.ok(stood.includes(column), `the control: she stands in ${column}, of ${stood.join(', ')}`);
    const ids = [hers, elsewhere, held];
    // The namespaces of her writes and of those derived of them, which her dictionaries are kept under.
    const herNamespaces = (await s.sql<Array<{ ns: string }>>`SELECT n.ns FROM core.tier3_namespaces n WHERE n.project_id = ${w.projectId} AND (EXISTS (SELECT 1 FROM core.memory_ids m
            WHERE m.project_id = n.project_id AND m.cluster_id = n.cluster_id AND m.memory_id = n.memory_id AND m.owner_id = ${w.writer})
        OR EXISTS (SELECT 1 FROM core.documents d WHERE d.project_id = n.project_id AND d.brief_ns = n.ns AND d.owner_id = ${w.writer})
        OR EXISTS (SELECT 1 FROM core.memories m WHERE m.project_id = n.project_id AND m.tier3_ns = n.ns AND m.owner_id = ${w.writer}))`).map((row) => row.ns);
    assert.ok(herNamespaces.length >= 5, 'the control: her writes\' and their brief\'s and records\'');
    herNamespaces.push(...spoken.namespaces, ...beside.namespaces.slice(1, 3));
    const herRecords = (await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memories WHERE project_id = ${w.projectId} AND owner_id = ${w.writer}`).map((row) => row.memory_id);
    assert.equal(herRecords.length, 2, 'the control: a record of hers of a document, and one of none');
    const erasureId = await confirmed(w, w.writer);
    const { masker, forgotten } = maskerDouble();
    const clock = { at: START };
    const made = runner(t, () => clock.at, masker);
    assert.equal(await made.pass(), 1);
    const waiting = await recordOf(w.projectId, erasureId);
    assert.deepEqual([waiting.step, waiting.last_failure, waiting.available_at.getTime() - START, waiting.documents, waiting.epoch], [stepsBefore('account'), 'requests_in_flight', WRITES_OVER_MS, 3, null],
        'every document of hers taken at once, the step put off until the writes begun before have ended; a live Space gives her a right: no epoch raised');
    const hersLeft = (await standingIn(s, [w.writer], w.projectId)).filter((column) => column !== 'authentication_sessions.subject');
    assert.deepEqual(hersLeft, ['cluster_members.subject', 'person_erasures.account', 'users.subject'], 'her right and the erasure\'s own record alone');
    assert.deepEqual(await standingIn(s, [HER_WORD, HER_ENTRY, ...ids.map((one) => one.memoryId)], w.projectId), [], 'no word of hers, no memory id');
    assert.equal(await made.pass(), 0, 'not taken again before');
    clock.at = waiting.available_at.getTime();
    assert.equal(await made.pass(), 1);
    const done = await recordOf(w.projectId, erasureId);
    assert.deepEqual([done.step, done.finished, done.named, done.closed, done.outcome?.accountDocuments, forgotten()], [ERASURE_STEPS.length, true, false, false, 3, 1], 'ended, its record naming nothing of her, the documents counted');
    assert.deepEqual(await standingIn(s, [w.writer], w.projectId), ['authentication_sessions.subject', ...HER_RIGHT], 'her right in the project and her sign-ins alone are left');
    assert.deepEqual(await standingIn(s, [HER_WORD, HER_ENTRY, ...ids.map((one) => one.memoryId)], w.projectId), []);
    assert.equal((await s.sql`SELECT 1 FROM core.document_fences WHERE project_id = ${w.projectId}`).length, 4, 'a fence a document of hers, the one deleted before among them');
    // Another's rows as they were, and hers that stay without her.
    const after = await everyRow(s, w.projectId);
    for (const [table, rows] of before) {
        if (DERIVED.has(table)) continue;
        const kept = new Set(after.get(table));
        const of = rows.filter((row) => ![w.writer, HER_WORD, '"test_shared"', '"test_unused"', ...herNamespaces, ...herRecords, ...ids.flatMap((one) => [one.memoryId, one.documentId])].some((needle) => row.includes(needle)));
        assert.deepEqual(of.filter((row) => !kept.has(row)), [], `${table}: a row of another's changed or went`);
    }
    assert.deepEqual(await standingIn(s, [...herNamespaces, ...herRecords], w.projectId), [], 'no namespace of a write of hers, nor its dictionary, and no record or vector of hers is left');
    const threads = await s.sql<Array<{ owner_id: string; at: number[] }>>`SELECT c.owner_id, array_agg(m.position::int ORDER BY m.position) AS at FROM core.conversations c JOIN core.conversation_messages m USING (project_id, cluster_id, conversation_id)
        WHERE c.project_id = ${w.projectId} GROUP BY c.conversation_id, c.owner_kind, c.owner_id ORDER BY c.owner_kind, c.owner_id`;
    assert.deepEqual(threads.map((x) => [x.owner_id === w.member, x.at]), [[false, [1, 2]], [true, [1, 2, 6]]], 'the app\'s thread whole, and the member\'s but the turns she sent and the answer one was given, each at its place');
    const types = await s.sql`SELECT type_name, created_by_kind, created_by IS NULL AS cleared, created_by_class FROM core.record_types WHERE project_id = ${w.projectId} AND origin = 'auto' ORDER BY type_name`;
    assert.deepEqual(types.map((x) => [x.type_name, x.created_by_kind, x.cleared, x.created_by_class === 'person']), [['test_app', 'app', false, false], ['test_shared', 'subject', true, true]],
        'the type another\'s record names stays, its creator\'s class kept and her id gone; the one nobody used went');
    const [shared] = await s.sql`SELECT description, fields, created_by_document, EXISTS (SELECT 1 FROM core.vocabulary_units u WHERE u.project_id = t.project_id AND u.type_name = t.type_name) AS counted
        FROM core.record_types t WHERE t.project_id = ${w.projectId} AND t.type_name = 'test_shared'`;
    assert.deepEqual({ ...shared }, { description: REDACTED, created_by_document: hers.documentId, counted: false, fields: [{ name: 'label', type: 'string', description: REDACTED, required: false },
        { name: 'since', type: 'date', description: REDACTED, required: true }] }, 'its contract whole, its creator\'s document named, and none of the text hers gave it: no description, no default, whatever its type');
    const requests = await s.sql`SELECT request_id, kind, state, owner_id, asked_digest IS NULL AS undigested FROM core.person_requests WHERE project_id = ${w.projectId} ORDER BY request_id`;
    assert.deepEqual(requests.map((r) => [r.request_id.slice(4, 5), r.kind, r.state, r.owner_id, r.undigested]),
        [['1', 'erasure', 'open', null, true], ['2', 'account', 'open', null, true], ['3', 'account', 'open', w.member, false]], 'her requests kept with who asked gone, another\'s as it was');
    assert.equal((await s.sql`SELECT 1 FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${theirs.documentId}`).length, 1);
});

// @lesson -- red with a write retired whatever turn names it (documentStages.ts, retireUnnamed): a turn's id is its sender's, and may be a memory's of another's in its Space;
// the write of that turn is retired with the memory's, its row names none, the commit is refused at each attempt and the erasure never ends.
test('a turn of another\'s whose id is a memory\'s of hers keeps its write and its dictionary: her erasure ends, the turn as it was', WAITS, async (t) => {
    const w = await stageWorld(s);
    const hers = await remembered(w, { content: `TEST I was born in ${HER_WORD}.`, memoryId: `1${'c'.repeat(31)}` });
    const theirs = await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: `TEST The ${THEIR_WORD} ledger?`, familyId: hers.memoryId }]);
    const ofTurn = () => s.sql`SELECT m.text, n.owner_kind, encode(d.ciphertext, 'hex') AS sealed FROM core.conversation_messages m JOIN core.tier3_namespaces n ON n.project_id = m.project_id AND n.ns = m.tier3_ns
        JOIN core.family_tier3_dictionaries d ON d.project_id = n.project_id AND d.ns = n.ns WHERE m.project_id = ${w.projectId} AND m.tier3_ns = ${theirs.namespaces[0]!}`;
    const before = [...await ofTurn()];
    assert.equal(before.length, 1, 'the control: the turn, its write and its dictionary');
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    await made.pass();
    clock.at = (await recordOf(w.projectId, erasureId)).available_at.getTime();
    await made.pass();
    assert.deepEqual([(await recordOf(w.projectId, erasureId)).finished, [...await ofTurn()]], [true, before]);
    assert.deepEqual(await standingIn(s, [HER_WORD], w.projectId), []);
});

/** A document's change row whole, as JSON, none where it has none. */
const changeRow = async (documentId: string): Promise<unknown> =>
    (await s.sql<Array<{ row: unknown }>>`SELECT pg_catalog.to_jsonb(c) AS row FROM core.document_changes c WHERE c.document_id = ${documentId}`)[0]?.row ?? null;

// @lesson -- red with a writer's part of her change rows taking a live one, in its check or its lot (documentChanges.ts, writerTombstones,
// writerChangesTaken): a document of hers received and staged between the part's choice and its take loses its row, or its owner and digest.
for (const published of [false, true]) {
    test(`her tombstones' part chosen, then a ${published ? 'published ' : ''}document of hers received and staged before its take: its live row left whole, in the part's two statements, and the next part her documents'`, WAITS, async (t) => {
        const w = await stageWorld(s);
        await remembered(w, { content: `TEST I was born in ${HER_WORD}.`, publish: true });
        const her = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
        assert.equal(await s.db.transaction((tx) => WRITER_PARTS.documents!.take(tx, her, START, 100)), 1, 'the control: her document deleted, its tombstone left');
        const url = new URL(maintenanceUrl());
        url.pathname = `/${s.name}`;
        const log = await statementLog(url.toString());
        t.after(() => log.close());
        const logged = connectDatabase(log.url, { max: 1 });
        t.after(() => logged.close());
        let fresh: Received | undefined;
        let live: unknown;
        await logged.db.transaction(async (tx) => {
            log.clear();
            assert.equal(await readWriterLeft(tx, her), 'document_changes', 'the control: her tombstone left');
            fresh = await remembered(w, { content: `TEST I moved to ${HER_WORD}.`, ...(published ? { publish: true } : {}) });
            live = await changeRow(fresh.documentId);
            assert.equal(await WRITER_PARTS.document_changes!.take(tx, her, START, 100), 1, 'her tombstone alone');
            assert.equal(log.statements().length, 2, 'the part read and taken in two statements, its check and its lot');
        });
        assert.notEqual(live, null, 'the control: the document she wrote meanwhile holds its row');
        assert.deepEqual(await changeRow(fresh!.documentId), live, 'its live row whole: its change, its owner, its publication, its ticket');
        assert.equal(await readWriterLeft(s.db, her), 'documents', 'the next part her documents');
        for (let part = await readWriterLeft(s.db, her); part !== null; part = await readWriterLeft(s.db, her)) {
            await s.db.transaction((tx) => WRITER_PARTS[part!]!.take(tx, her, START, 100));
        }
        const hers = await s.sql`SELECT 1 FROM core.document_changes WHERE project_id = ${w.projectId} AND owner_id = ${TEST_CHANGE_OWNERS({ kind: 'subject', id: w.writer })}`;
        assert.equal(hers.length, 0, 'and once it is taken, none of her rows left under her owner');
    });
}

// @lesson -- red with a thread's messages taken before its conversation is held (writerRows.ts, conversations): a turn in flight wrote its rows behind them, and its
// write, which the conversation's cascade names no more, stayed with its dictionary.
test('a long thread goes a batch at a time under its conversation\'s row, held before its messages are read, and the conversation with its last', WAITS, async () => {
    const w = await stageWorld(s);
    const { conversationId, namespaces } = await threadOf(s, w, { kind: 'subject', id: w.writer }, Array.from({ length: 5 }, (_, i) => ({ text: `TEST ${HER_WORD} ${i}.`, answer: 'TEST Noted.' })));
    const writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const left = async () => [(await s.sql`SELECT 1 FROM core.conversation_messages WHERE conversation_id = ${conversationId}`).length, (await s.sql`SELECT 1 FROM core.conversations WHERE conversation_id = ${conversationId}`).length,
        (await s.sql`SELECT 1 FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} AND ns IN ${s.sql([...namespaces])}`).length];
    const take = () => s.db.transaction((tx) => WRITER_PARTS.conversations!.take(tx, writer, START, 4));
    const seen: number[][] = [];
    const held = await s.db.transaction(async (tx) => {
        await WRITER_PARTS.conversations!.take(tx, writer, START, 4);
        // As a turn's write takes it (maskedIngest.ts, turnHeadPart), were it not for its wait.
        return s.sql`SELECT 1 FROM core.conversations WHERE conversation_id = ${conversationId} FOR UPDATE NOWAIT`.then(() => 'free', (error: { readonly code?: string }) => error.code);
    });
    assert.equal(held, '55P03', 'held while its messages go');
    seen.push(await left());
    while (await take() > 0) seen.push(await left());
    assert.deepEqual(seen.map(([messages, conversation]) => [messages, conversation]), [[6, 1], [2, 1], [0, 0]]);
    assert.deepEqual(await left(), [0, 0, 0], 'and each turn\'s write with it');
});

for (const [written, idOf] of [['an app\'s', (key: StageKey) => key.appId], ['a key\'s', (key: StageKey) => key.keyId]] as const) {
    // @lesson -- red with a writer's rows found by the id alone (writerRows.ts, owned, aDocument, itsRecords, record_types, sentBy): the rows of an app whose id is her
    // subject, or the turns sent under a key whose id is, went with hers.
    test(`an account whose subject is written as ${written} id takes that person's rows and none of the app's: a writer is its kind and its id`, WAITS, async (t) => {
        const world = await stageWorld(s);
        const key = await stageKey(s, world);
        // A subject is any text the identity provider gives: here the very id of the project's app, or of its key.
        const subject = idOf(key);
        await searchWorld(s).member(world.projectId, world.clusterId, subject);
        const w: StageWorld = { ...world, writer: subject };
        const apps = await remembered(w, { content: `TEST The app filed the ${THEIR_WORD} invoice.`, key });
        await created(w, 'test_app', 'app', key.appId, apps.documentId, apps.documentId);
        await threadOf(s, w, { kind: 'app', id: key.appId, key }, [{ text: `TEST The ${THEIR_WORD} order?`, answer: 'TEST Sent.' }]);
        await remembered(w, { content: `TEST I was born in ${HER_WORD}.` });
        await created(w, 'test_hers', 'subject', subject, `doc_${'0'.repeat(32)}`, null);
        await threadOf(s, w, { kind: 'subject', id: subject }, [{ text: `TEST My ${HER_WORD} papers?`, answer: 'TEST Kept.' }]);
        const of = async (kind: string) => (await s.sql<Array<{ n: number[] }>>`SELECT ARRAY[(SELECT count(*)::int FROM core.documents WHERE project_id = ${w.projectId} AND owner_kind = ${kind}),
            (SELECT count(*)::int FROM core.memories WHERE project_id = ${w.projectId} AND owner_kind = ${kind}), (SELECT count(*)::int FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND owner_kind = ${kind}),
            (SELECT count(*)::int FROM core.memory_ids WHERE project_id = ${w.projectId} AND owner_kind = ${kind}),
            (SELECT count(*)::int FROM core.conversation_messages m JOIN core.conversations c USING (project_id, cluster_id, conversation_id) WHERE c.project_id = ${w.projectId} AND c.owner_kind = ${kind}),
            (SELECT count(*)::int FROM core.record_types WHERE project_id = ${w.projectId} AND created_by_kind = ${kind} AND created_by IS NOT NULL)] AS n`)[0]!.n;
        const before = await of('app');
        assert.ok(before.every((n) => n > 0), `the control: the app's rows of every part: ${before.join()}`);
        const erasureId = await confirmed(w, subject);
        const clock = { at: START };
        const made = runner(t, () => clock.at);
        await made.pass();
        clock.at = (await recordOf(w.projectId, erasureId)).available_at.getTime();
        await made.pass();
        assert.deepEqual([(await recordOf(w.projectId, erasureId)).finished, await of('subject'), await of('app')], [true, [0, 0, 0, 0, 0, 0], before]);
    });
}

// @lesson -- red with the erasure's end asking the upkeep of no table its account's step wrote (erasureRunner.ts, ERASURE_ROOTS), or of none its sign-ins' rows went from
// (accountErasure.ts, ACCOUNT_ROOTS): the dead versions and the index entries of her memory ids, her requests, her sign-ins and her epoch kept her subject. Red with no round
// of the indexes that keep her begun (erasureRunner.ts, ACCOUNT_ERASURE_ROOTS; writerIndexes.ts): the bounds of the pages that parted at her rows kept it, past every vacuum.
test('once its upkeep is served an erasure by her account leaves no dead row version, no index entry, no bound of an index and no statistic of what it took', WAITS, async (t) => {
    const { w, hers, held } = await written();
    const digest = (of: string) => `pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('TEST ${w.projectId} ${of} ' || g, 'UTF8')), 'hex')`;
    await moreLike(s, 'ingest_jobs', `job_id = '${hers.jobId}'`, { job_id: `'job_' || pg_catalog.left(${digest('job')}, 32)`, idempotency_key_digest: digest('key') }, 400);
    await moreLike(s, 'memory_ids', `memory_id = '${hers.memoryId}'`, { memory_id: `pg_catalog.left(${digest('memory')}, 32)` }, 400);
    // Her only rights given up before: her account is closed with it, its epoch goes and the rows of her sign-ins, those her requests were asked under among them.
    for (const clusterId of ['default', 'annex']) await writerRemoved(s, { ...w, clusterId });
    const [subject, expiresAt] = [w.writer, new Date(START + 60_000)];
    const grant = await insertRefreshFamily(s.db, { subject, createdAt: AT, expiresAt });
    await insertFlow(s.db, { subject, expiresAt });
    await insertCode(s.db, { subject, expiresAt });
    await insertCode(s.db, { subject, expiresAt, refreshFamilyId: grant });
    await insertRefreshToken(s.db, grant, { createdAt: AT, consumed: false });
    await insertEdgeMcpToken(s.db, grant, { tokenHash: bearerSecretHash(mintBearerSecret()), subject, createdAt: AT, expiresAt });
    await s.sql.unsafe('VACUUM ANALYZE core.cluster_members');
    await s.sql.unsafe('ANALYZE');
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    // Its three passes: what she wrote, what was still in flight then, and her sign-ins' rows.
    for (let passes = 0; passes < 3; passes += 1) {
        clock.at = Math.max(clock.at, (await recordOf(w.projectId, erasureId)).available_at.getTime());
        await made.pass();
    }
    assert.equal((await recordOf(w.projectId, erasureId)).finished, true);
    assert.ok((await itemsHolding(s, ['ingest_jobs'], [w.writer])).some((at) => at.startsWith('ingest_jobs_operation_uq ')), 'the control: her rows gone, an index of them holds her');
    assert.ok(await upkeepServed(t, s) > 0, 'the upkeep served');
    await s.sql.unsafe('ANALYZE');
    const values = [w.writer, HER_WORD, HER_ENTRY, hers.memoryId, held.documentId];
    assert.deepEqual(await statisticsHolding(s, values), [], 'no statistic of core holds her subject, a word or an entry of hers or an id of her writes');
    const tables = (await s.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::pg_catalog.regnamespace
        AND relkind = 'r' AND NOT relispartition AND relname <> 'upkeep_asks' ORDER BY relname`).map((r) => r.relname);
    // The Spaces' counters, which her parts moved, hold a count alone: no table of what she wrote.
    assert.deepEqual(await deadLeft(s, tables.filter((table) => table !== 'deletion_counters')), {}, 'no table of core holds a dead row version or a dead item identifier');
    // What the people's tables and the audit keep of an account is theirs, live rows and no more: every other table's pages hold none of her.
    const keeps = new Set(['users', 'cluster_members', 'audit_logs']);
    const rest = tables.filter((table) => !keeps.has(table));
    assert.deepEqual(await itemsHolding(s, rest, [w.writer, HER_WORD, HER_ENTRY]), [], 'no row version, no index entry and no bound of an index holds her');
    // An id of a write of hers names nobody: a bound may keep one until its index is built again, and an entry none.
    assert.deepEqual(await itemsHolding(s, rest, [hers.memoryId], { bounds: false }), [], 'no row version and no index entry holds her write\'s id');
});

// @lesson -- red with the drain shorter than a ticket's life, or with none waited for (erasureRunner.ts, eraseByAccount): the page admitted before the closing
// and enqueued after the first pass stayed, her subject on its job, its document and its memory id.
test('a write of hers whose door admitted it before her account was closed, enqueued after the first pass, is gone at the erasure\'s end; one she sends once it has ended is new and stays', WAITS, async (t) => {
    const w = await stageWorld(s);
    await remembered(w, { content: `TEST I was born in ${HER_WORD}.` });
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    await made.pass();
    assert.deepEqual(await standingIn(s, [HER_WORD], w.projectId), []);
    const waiting = await recordOf(w.projectId, erasureId);
    // The last instant a ticket taken at the closing may be enqueued at, and its request's end.
    const late = await receive(s, w, { content: `TEST A page of ${HER_WORD}, admitted before and late.`, at: new Date(START + TICKET_LIFETIME_SECONDS * 1_000 + REQUEST_LIFE_MS) });
    assert.ok((await standingIn(s, [HER_WORD], w.projectId)).includes('ingest_jobs.request'), 'the control: it stands in her name');
    assert.ok(waiting.available_at.getTime() > START + TICKET_LIFETIME_SECONDS * 1_000 + REQUEST_LIFE_MS, 'the step is run again past it');
    clock.at = waiting.available_at.getTime() - 1;
    assert.equal(await made.pass(), 0);
    clock.at += 1;
    assert.equal(await made.pass(), 1);
    assert.equal((await recordOf(w.projectId, erasureId)).finished, true);
    assert.deepEqual(await standingIn(s, [HER_WORD, late.memoryId, late.documentId], w.projectId), []);
    assert.deepEqual(await standingIn(s, [w.writer], w.projectId), HER_RIGHT);
    const anew = await receive(s, w, { content: `TEST I wrote this after: ${HER_WORD}.`, memoryId: late.memoryId });
    assert.deepEqual([anew.version, (await standingIn(s, [w.writer], w.projectId)).includes('documents.owner_id')], [1, true], 'a new document of hers, its memory id free again, from its first version');
});

// @lesson -- red with her rows not taken again once every request begun before the closing is over (erasureRunner.ts, eraseByAccount): an attempt whose first
// taking is under way as the wait ends leaves what was enqueued since, and ends the erasure over it.
test('a write of hers admitted before her account was closed and enqueued behind an attempt\'s taking, the wait over before the attempt reads it, goes with that attempt', WAITS, async (t) => {
    const w = await stageWorld(s);
    await remembered(w, { content: `TEST I was born in ${HER_WORD}.` });
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    let late: Received | undefined;
    // The read of what may still write answers once the late write is there and the clock past the wait's end.
    const db = answersHeld(s.db, 'max(f.expires_at)', async () => {
        late ??= await receive(s, w, { content: `TEST A page of ${HER_WORD}, late.`, at: new Date(START + TICKET_LIFETIME_SECONDS * 1_000) });
        clock.at = START + WRITES_OVER_MS;
    });
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db } as DatabaseHandle, masker: maskerDouble().masker, now: () => clock.at });
    t.after(() => made.close());
    assert.equal(await made.pass(), 1);
    const { finished, attempts } = await recordOf(w.projectId, erasureId);
    assert.deepEqual([finished, attempts, late !== undefined], [true, 1, true], 'the control: ended at its first attempt, the write sent meanwhile');
    assert.deepEqual(await standingIn(s, [HER_WORD, late!.memoryId, late!.documentId], w.projectId), []);
});

for (const stage of [1, 2, 3] as const) {
    // @lesson -- a stage that read her document before the erasure deleted it writes nothing after: red with the document's row left to the stage (writerRows.ts,
    // documents, its lock and its delete), whose transition then found the row it moves.
    test(`a stage of her document in flight, its ${['first', 'second', 'third'][stage - 1]}, held while the erasure takes the document, writes nothing of hers once it goes on`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const page = await receive(s, w, { content: `TEST I was born in ${HER_WORD}.` });
        const doubles = laterDoubles([], t);
        const job = stage === 1 ? (await claimed(s, [stageJob(page, 1)]))[0]! : await throughStages(s, w, page, stage, doubles);
        const held = stage === 1 ? doubles.embed.hold() : doubles.model.hold('');
        const attempt = stage === 1 ? runStageOne(firstPorts(w, s.db, doubles.embed), job) : stage === 2 ? runStageTwo(laterPorts(w, s.db, doubles), job) : runStageThree(laterPorts(w, s.db, doubles), job);
        const settled = attempt.then((outcome) => outcome.kind, (error: unknown) => (error as Error).name);
        await reachedBy(held.reached, attempt, 'its call');
        const erasureId = await confirmed(w, w.writer);
        const clock = { at: START };
        const made = runner(t, () => clock.at);
        await made.pass();
        held.release();
        const ended = await settled;
        assert.notEqual(ended, 'committed', 'nothing committed');
        assert.deepEqual(await standingIn(s, [HER_WORD, page.documentId], w.projectId), [], `nothing of hers written: ${ended}`);
        clock.at = (await recordOf(w.projectId, erasureId)).available_at.getTime();
        await made.pass();
        assert.deepEqual([(await recordOf(w.projectId, erasureId)).finished, await standingIn(s, [w.writer], w.projectId)], [true, HER_RIGHT]);
    });
}

// @lesson -- red with the claim waiting for every older erasure of the project (personErasureRecord.ts, WAITS_FOR_AN_OLDER, the older's step): the second waited a
// quarter of an hour for the first's requests; and red with the next instant read of none but the oldest: the timer slept past the second.
test('an account\'s erasure that waits for the requests begun before it holds up no other of its project', WAITS, async (t) => {
    const w = await stageWorld(s);
    await receive(s, w, { content: `TEST I was born in ${HER_WORD}.` });
    const first = await confirmed(w, w.writer);
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    assert.equal(await made.pass(), 1);
    const second = await confirmed(w, w.member, AT.getTime() + 4_000);
    assert.equal(await nextPersonErasureDue(s.db), AT.getTime() + 4_000, 'the second\'s instant, not the first\'s');
    assert.equal(await made.pass(), 1, 'the second taken while the first waits');
    for (const erasureId of [first, second]) assert.equal((await recordOf(w.projectId, erasureId)).last_failure, 'requests_in_flight');
    clock.at += WRITES_OVER_MS;
    assert.equal(await made.pass(), 2);
    for (const erasureId of [first, second]) assert.equal((await recordOf(w.projectId, erasureId)).finished, true);
});

// @lesson -- red with an erasure by account alone waiting for an older one whose rows are not taken (personErasureRecord.ts, WAITS_FOR_AN_OLDER, its own step): an
// erasure by identity that fails at every try held it for ever, nothing she wrote taken and her account not closed.
test('an erasure by account alone waits for no older one of its project, stuck at its first step; one by identity, newer, does', WAITS, async (t) => {
    const w = await stageWorld(s);
    await receive(s, w, { content: `TEST I was born in ${HER_WORD}.` });
    const byIdentity = (digit: string, confirmedAt: number) => s.sql`INSERT INTO core.person_erasures (project_id, erasure_id, generation, identity, identities, step, confirmed_by, confirmed_at,
            idempotency_key_digest, request_fingerprint, available_at)
        VALUES (${w.projectId}, ${`era_${digit.repeat(32)}`}, 0, ${'a1'.repeat(8)}, ${s.sql.json(['a1'.repeat(8)])}, 0, ${w.owner}, ${new Date(confirmedAt)}, ${digit.repeat(64)}, ${'0'.repeat(64)},
            ${new Date(digit === 'a' ? START + 3_600_000 : confirmedAt)})`;
    await byIdentity('a', AT.getTime() + 1_000);
    const hers = await confirmed(w, w.writer);
    await byIdentity('b', AT.getTime() + 4_000);
    assert.equal(await nextPersonErasureDue(s.db), AT.getTime() + 3_000, 'the account\'s instant: the older\'s pause is an hour\'s');
    assert.equal(await runner(t, () => START).pass(), 1, 'hers alone');
    const attempts = await s.sql<Array<{ erasure_id: string; attempts: number }>>`SELECT erasure_id, attempts FROM core.person_erasures WHERE project_id = ${w.projectId} ORDER BY confirmed_at`;
    assert.deepEqual(attempts.map((a) => a.attempts), [0, 1, 0], 'the older in its pause, hers taken, the newer by identity behind the older');
    assert.equal((await recordOf(w.projectId, hers)).last_failure, 'requests_in_flight');
    assert.deepEqual(await standingIn(s, [HER_WORD], w.projectId), []);
    await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
});

const REFUSED = { ok: false, refusal: 'document_deleted' };
// @lesson -- red with her documents' fences taken by the erasure: a page its door admitted before a deletion makes the deleted document anew, and an upload begun
// before the erasure, resumed after it, is received without the pages the erasure took, a version that never completes.
test('what a deletion of hers refuses it refuses past her erasure: a page admitted before her document went, by an administrator while the erasure waits or by its last pass, and a page of the upload it found open, resumed once it ended; a new upload is received', WAITS, async (t) => {
    const w = await stageWorld(s);
    const source = (digit: string) => `pdf_${digit.repeat(16)}`;
    const page = (digit: string, number: number, version: string) => ({ sourceDoc: source(digit), number, version: version.repeat(16), pages: '1-2' });
    await receive(s, w, { content: `TEST Page one of my ${HER_WORD} diary.`, page: page('a', 1, '5a') });
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    await made.pass();
    const [administrators, lastPass] = [await receive(s, w, { content: 'TEST Page one of the ledger.', page: page('b', 1, '5b') }), await receive(s, w, { content: 'TEST Page one of the atlas.', page: page('c', 1, '5c') })];
    const [ticket, mark] = [await receiptTicketOf(s.db), await markOf(s, w)];
    assert.equal((await eraseDocument(s.db, { projectId: w.projectId, documentId: administrators.documentId })).erased, true);
    clock.at = (await recordOf(w.projectId, erasureId)).available_at.getTime();
    await made.pass();
    assert.equal((await recordOf(w.projectId, erasureId)).finished, true);
    assert.equal((await s.sql`SELECT 1 FROM core.documents WHERE document_id = ${lastPass.documentId}`).length, 0, 'the control: taken by the last pass');
    const late = [await admitted(s, w, { content: 'TEST Page two of the ledger.', ticket, mark, page: page('b', 2, '5b') }), await admitted(s, w, { content: 'TEST Page two of the atlas.', ticket, mark, page: page('c', 2, '5c') }),
        await admitted(s, w, { content: `TEST Page two of my ${HER_WORD} diary.`, page: page('a', 2, '5a') })];
    assert.deepEqual(late.map((one) => one.answer), [REFUSED, REFUSED, REFUSED]);
    assert.deepEqual([(await s.sql`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId}`).length, await standingIn(s, [w.writer], w.projectId)], [0, HER_RIGHT], 'nothing of them written');
    assert.equal((await receive(s, w, { content: 'TEST Page one of my diary, sent whole again.', page: page('a', 1, '6a') })).version, 1, 'a new upload of it');
});

// @lesson -- red with a part's end written under no lease (personErasureRecord.ts, recordAccountPart): the part of a runner whose lease was taken over stays done;
// and red with the lease not renewed at a part: another runner takes the erasure while the first still runs it.
test('a part of an account\'s rows is taken under the erasure\'s lease, renewed at each: taken over, the part goes back with it', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const n of [1, 2, 3]) await receive(s, w, { content: `TEST Note ${n} of ${HER_WORD}.` });
    const erasureId = await confirmed(w, w.writer);
    // Each read of the runner's clock a second later: three documents' parts pass a lease of five seconds, each renewing it.
    const clock = { at: START };
    const made = runner(t, () => { clock.at += 1_000; return clock.at; }, undefined, 5_000);
    assert.equal(await made.pass(), 1);
    const waiting = await recordOf(w.projectId, erasureId);
    assert.deepEqual([waiting.attempts, waiting.last_failure, waiting.documents], [1, 'requests_in_flight', 3], 'one attempt, every part under its own renewed lease');
    // The lease another runner takes while a part runs: the document's lock held by the lesson, the record's lease changed, the part then refused.
    await receive(s, w, { content: `TEST A late note of ${HER_WORD}.` });
    const at = waiting.available_at.getTime();
    const claim = (await claimPersonErasure(s.db, at, randomUUID(), 60_000))!;
    await s.sql`UPDATE core.person_erasures SET lease_id = gen_random_uuid() WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    await assert.rejects(takeAccountRows(s.db, claim, writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS),
        { rows: 100, leaseMs: 60_000, now: () => at, signal: new AbortController().signal }), ErasureLeaseLost);
    assert.ok((await standingIn(s, [HER_WORD], w.projectId)).includes('ingest_jobs.request'), 'the part rolled back: her late note stands');
    await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
});

/** Whether the account has a live session, an open family and a logout epoch. */
async function accountOf(subject: string): Promise<{ live: number; epoch: string | null }> {
    const [row] = await s.sql<Array<{ live: number; epoch: string | null }>>`SELECT (SELECT count(*)::int FROM core.authentication_sessions WHERE subject = ${subject} AND revoked_at IS NULL) AS live,
        (SELECT epoch::text FROM core.logout_epochs WHERE subject = ${subject}) AS epoch`;
    return row!;
}

// @lesson -- red with the account closed whatever its rights (accountErasure.ts, closeAccount, holdsRight): a member of another project signed out of it, and her
// epoch gone; red with the epoch deleted whatever raised it (authenticationSessions.ts, endAccount): a later logout's went, and an attempt begun before it would mint; red
// with her sessions' rows waited for before another step's end (erasureRunner.ts, run): what she wrote late and the masker's sessions stood an hour more.
test('her account is closed only where no live project gives her a right: her sessions end and her epoch goes with the erasure\'s end; with a right anywhere, or one given since, or a later logout, it stays', WAITS, async (t) => {
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(s.db), terminator: { async endSessions() { return { ended: true }; } } as never, now: () => START });
    const [gone, elsewhere, back, again] = [await stageWorld(s), await stageWorld(s), await stageWorld(s), await stageWorld(s)];
    const other = await stageWorld(s);
    for (const w of [gone, elsewhere, back, again]) {
        await receive(s, w, { content: `TEST I was born in ${HER_WORD}.` });
        await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
        await sessionProof(s, w.writer, 'data', AT.getTime());
        await s.sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${w.writer}, 0)`;
        await writerRemoved(s, w);
    }
    await searchWorld(s).member(other.projectId, other.clusterId, elsewhere.writer);
    await sessionProof(s, elsewhere.writer, 'data', AT.getTime() - 900_000);
    // A project marked deleted gives no one a right, whatever its rows say until they go.
    const marked = await stageWorld(s);
    await searchWorld(s).member(marked.projectId, marked.clusterId, gone.writer);
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${marked.projectId}`;
    const erased = new Map<StageWorld, string>();
    for (const w of [gone, elsewhere, back, again]) erased.set(w, await confirmed(w, w.writer));
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    assert.equal(await made.pass(), 4);
    for (const w of [gone, back, again]) {
        const closed = await accountOf(w.writer);
        assert.deepEqual([closed.live, Number(closed.epoch) > 0, (await recordOf(w.projectId, erased.get(w)!)).epoch], [0, true, closed.epoch], 'signed out, her epoch raised, kept on the record');
    }
    assert.deepEqual(await accountOf(elsewhere.writer), { live: 2, epoch: '0' }, 'a member of another project stays signed in, no session of hers revoked, her epoch as it was');
    await searchWorld(s).member(other.projectId, other.clusterId, back.writer);
    await subjects.revokeSubject(again.writer);
    const later = (await accountOf(again.writer)).epoch;
    clock.at += WRITES_OVER_MS;
    assert.equal(await made.pass(), 4);
    assert.equal((await recordOf(elsewhere.projectId, erased.get(elsewhere)!)).finished, true, 'nothing of hers ended, nothing to wait for: not even her session over just before');
    for (const w of [gone, back, again]) {
        const waiting = await recordOf(w.projectId, erased.get(w)!);
        assert.deepEqual([waiting.step, waiting.last_failure, waiting.available_at.getTime()], [stepsBefore('record'), 'requests_in_flight', START + SESSIONS_OVER_MS], 'every step but its end done');
    }
    clock.at = START + SESSIONS_OVER_MS;
    assert.equal(await made.pass(), 3);
    for (const w of [gone, back, again]) assert.equal((await recordOf(w.projectId, erased.get(w)!)).finished, true);
    assert.equal((await accountOf(gone.writer)).epoch, null, 'no right anywhere, no logout since: her epoch is gone');
    assert.equal((await accountOf(elsewhere.writer)).epoch, '0');
    assert.ok((await accountOf(back.writer)).epoch !== null, 'a right given since: the account is in use, its epoch stays');
    assert.equal((await accountOf(again.writer)).epoch, later, 'a logout since raised it: what it refuses may be in flight, and it stays');
    assert.equal((await accountOf(other.writer)).epoch, null, 'another\'s as it was');
});

// @lesson -- red with the attempts' end read again where the closing made again finds her right still (erasureRunner.ts, eraseByAccount): each pass
// of her account's step read it twice at one instant, a statement and two round trips that could put nothing off the first had not.
test('her account kept for a right elsewhere, a pass of its step reads the end of the attempts begun before its closing once', WAITS, async (t) => {
    const [w, other] = [await stageWorld(s), await stageWorld(s)];
    await writerRemoved(s, w);
    await searchWorld(s).member(other.projectId, other.clusterId, w.writer);
    const erasureId = await confirmed(w, w.writer);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const database = connectDatabase(log.url, { max: 1 });
    t.after(() => database.close());
    const clock = { at: START };
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database, masker: maskerDouble().masker, now: () => clock.at });
    t.after(() => made.close());
    await made.pass();
    const put = await recordOf(w.projectId, erasureId);
    assert.deepEqual([put.last_failure, put.closed, put.epoch], ['requests_in_flight', true, null], 'the control: closed, her right elsewhere ending nothing, and put off');
    clock.at = put.available_at.getTime();
    log.clear();
    await made.pass();
    const reads = log.statements().filter((text) => text.includes('max(f.expires_at)')).length;
    assert.deepEqual([reads, (await recordOf(w.projectId, erasureId)).step >= stepsBefore('lexicons')], [1, true], 'her account\'s step done, the attempts\' end read once');
});

// @lesson -- red with the closing made once whatever it found (erasureRunner.ts, eraseByAccount, closeAccountAgain): her last right ended while the erasure waited,
// and her session and her epoch stayed with nothing left to take them; and red with nothing waited for after the second closing.
test('an account whose last right ends while its erasure waits is closed at the last pass, what began before that waited for in its turn: at the end no session of hers is live and no epoch is left', WAITS, async (t) => {
    const w = await stageWorld(s);
    await sessionProof(s, w.writer, 'data', AT.getTime());
    await s.sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${w.writer}, 0)`;
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    const made = runner(t, () => clock.at);
    await made.pass();
    assert.deepEqual([(await recordOf(w.projectId, erasureId)).epoch, await accountOf(w.writer)], [null, { live: 1, epoch: '0' }], 'the control: in use, not closed');
    await writerRemoved(s, w);
    clock.at += WRITES_OVER_MS;
    await made.pass();
    const closed = await recordOf(w.projectId, erasureId);
    assert.deepEqual([closed.finished, closed.last_failure, closed.available_at.getTime() - clock.at, Number(closed.epoch) > 0, (await accountOf(w.writer)).live], [false, 'requests_in_flight', WRITES_OVER_MS, true, 0]);
    clock.at += SESSIONS_OVER_MS;
    await made.pass();
    assert.deepEqual([(await recordOf(w.projectId, erasureId)).finished, await accountOf(w.writer)], [true, { live: 0, epoch: null }]);
});

// @lesson -- red with the end going by the closing the claim read alone (erasureRunner.ts, run, closed): an attempt that closed the account itself, its waits over while it
// ran, as a long taking of rows lets them be, ended the erasure with her epoch and her session's row left.
test('an account closed by the very attempt that ends its erasure, the waits over while it ran, leaves no epoch and no row of a session', WAITS, async (t) => {
    const w = await stageWorld(s);
    await sessionProof(s, w.writer, 'data', AT.getTime());
    await writerRemoved(s, w);
    const erasureId = await confirmed(w, w.writer);
    const clock = { at: START };
    const db = answersHeld(s.db, 'max(f.expires_at)', async () => { clock.at = START + SESSIONS_OVER_MS; });
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db } as DatabaseHandle, masker: maskerDouble().masker, now: () => clock.at });
    t.after(() => made.close());
    assert.equal(await made.pass(), 1);
    const { finished, attempts } = await recordOf(w.projectId, erasureId);
    const sessions = await s.sql`SELECT 1 FROM core.authentication_sessions WHERE subject = ${w.writer}`;
    assert.deepEqual([finished, attempts, sessions.length, (await accountOf(w.writer)).epoch], [true, 1, 0, null]);
});

// @lesson -- red with a part of an account's erasure that settles nothing of her memory once it has committed (accountErasure.ts, takeAccountRows; writerRows.ts,
// the documents part's `settle`): a member's write that bound it in the part's flight, past its lock, kept its binding and its request's.
test('her memory a part of her account\'s erasure takes, a member\'s write replacing it made in the part\'s flight past its lock: settled once the part commits', WAITS, async (t) => {
    const w = await stageWorld(s);
    const hers = await remembered(w, { content: `TEST My boat is moored at ${HER_WORD}.`, publish: true });
    await confirmed(w, w.writer);
    const claim = (await claimPersonErasure(s.db, START, randomUUID(), 60_000))!;
    const letGo = await heldAt(t, s.sql, 'documents', 'DELETE', `OLD.document_id = '${hers.documentId}'`, 'BEFORE');
    const taking = takeAccountRows(s.db, claim, writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS),
        { rows: 100, leaseMs: 60_000, now: () => START + 1_000, signal: new AbortController().signal });
    taking.catch(() => {});
    await lockWaits(t, s, 1, 'her part held as it deletes her memory', taking);
    const write = { content: 'TEST The boat is moored at the north berth.', subject: w.member, reader: { kind: 'subject' as const, subject: w.member },
        replaces: { document: hers.documentId, because: 'changed' as const } };
    const replacing = await receive(s, w, write);
    const bindingOf = async () => (await s.sql`SELECT replaces_document AS document, replaces_because AS because, request ? 'replaces' AS asked FROM core.ingest_jobs
        WHERE job_id = ${replacing.jobId}`)[0];
    assert.deepEqual({ ...await bindingOf() }, { document: hers.documentId, because: 'changed', asked: true }, 'the control: bound, her part in flight');
    await letGo();
    await taking;
    assert.deepEqual({ ...await bindingOf() }, { document: null, because: 'changed', asked: false });
    await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
});

// @lesson -- red with a part's end that leaves the lease as it was (personErasureRecord.ts, recordAccountPart): a runner that took the erasure at the first lease's end
// would run its parts beside this one's.
test('the lease a part renews holds the erasure from that part on, not from its claim: no other runner takes it while the parts go on', WAITS, async () => {
    const w = await stageWorld(s);
    await receive(s, w, { content: `TEST I was born in ${HER_WORD}.` });
    const erasureId = await confirmed(w, w.writer);
    const claim = (await claimPersonErasure(s.db, START, randomUUID(), 60_000))!;
    assert.equal(claim.erasureId, erasureId);
    const later = START + 50_000;
    await takeAccountRows(s.db, claim, writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS), { rows: 100, leaseMs: 60_000, now: () => later, signal: new AbortController().signal });
    assert.equal(await claimPersonErasure(s.db, START + 60_001, randomUUID(), 60_000), null, 'past the claim\'s own end, held still');
    assert.equal((await claimPersonErasure(s.db, later + 60_000, randomUUID(), 60_000))?.erasureId, erasureId, 'and taken over at the renewed one\'s');
    await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
});

// @lesson -- red with a failure of either store the closing writes kept as unknown (erasureRunner.ts, failureOf): the administrator read no statement in it.
test('a statement of the closing that fails, on her sessions or on her epoch, is kept as a statement\'s failure, and the account closed at the next try', WAITS, async (t) => {
    for (const [table, event] of [['authentication_sessions', 'UPDATE'], ['logout_epochs', 'INSERT OR UPDATE']] as const) {
        const w = await stageWorld(s);
        await sessionProof(s, w.writer, 'data', AT.getTime());
        await writerRemoved(s, w);
        const erasureId = await confirmed(w, w.writer);
        await s.sql.unsafe(`CREATE FUNCTION core.lesson_bound() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.subject = '${w.writer}' THEN RAISE EXCEPTION 'TEST bound' USING ERRCODE = '57014'; END IF; RETURN NEW; END $$;
            CREATE TRIGGER lesson_bound BEFORE ${event} ON core.${table} FOR EACH ROW EXECUTE FUNCTION core.lesson_bound()`);
        const clock = { at: START };
        const made = runner(t, () => clock.at);
        await made.pass();
        await s.sql.unsafe(`DROP TRIGGER lesson_bound ON core.${table}; DROP FUNCTION core.lesson_bound()`);
        const off = await recordOf(w.projectId, erasureId);
        assert.deepEqual([off.step, off.last_failure, off.closed, (await accountOf(w.writer)).live], [stepsBefore('account'), 'statement', false, 1], table);
        clock.at = off.available_at.getTime();
        await made.pass();
        assert.deepEqual([(await recordOf(w.projectId, erasureId)).last_failure, (await accountOf(w.writer)).live], ['requests_in_flight', 0], table);
        await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
    }
});

// @lesson -- red with the closing's instant read before its commit (accountErasure.ts, closeAccount): what she begins while it waits is before the
// closing, and the erasure ends short of it; and red with a closing written under no lease (personErasureRecord.ts, recordAccountClosed).
test('a closing is as of its commit, whatever it waited for, and is written under the erasure\'s lease alone', WAITS, async (t) => {
    const w = await stageWorld(s);
    await s.sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${w.writer}, 0)`;
    await writerRemoved(s, w);
    const erasureId = await confirmed(w, w.writer);
    const claim = (await claimPersonErasure(s.db, START, randomUUID(), 600_000))!;
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.logout_epochs WHERE subject = ${w.writer} FOR UPDATE`);
    const clock = { at: START };
    const closing = closeAccount(s.db, claim, w.writer, () => clock.at);
    closing.catch(() => {});
    await lockWaits(t, s, 1, 'the closing, on her epoch\'s row', closing);
    clock.at += 30_000;
    await letGo();
    assert.equal((await closing).at, START + 30_000);
    await s.sql`UPDATE core.person_erasures SET lease_id = gen_random_uuid(), account_closed_at = NULL, account_epoch = NULL WHERE erasure_id = ${erasureId}`;
    await assert.rejects(closeAccount(s.db, claim, w.writer, () => clock.at), ErasureLeaseLost);
    assert.equal((await recordOf(w.projectId, erasureId)).closed, false, 'nothing written on another runner\'s erasure');
    await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
});

// @lesson -- red with the runner's end not read between two parts (accountErasure.ts, takeAccountRows): a worker asked to stop went on for as long as an account has rows.
test('a runner that ends stops between two parts of an account\'s rows, the parts taken kept', WAITS, async () => {
    const w = await stageWorld(s);
    for (const n of [1, 2, 3]) await receive(s, w, { content: `TEST Note ${n} of ${HER_WORD}.` });
    await confirmed(w, w.writer);
    const claim = (await claimPersonErasure(s.db, START, randomUUID(), 60_000))!;
    const ended = new AbortController();
    const writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    await assert.rejects(takeAccountRows(s.db, claim, writer, { rows: 100, leaseMs: 60_000, now: () => { ended.abort(); return START; }, signal: ended.signal }), { name: 'AbortError' });
    assert.equal((await s.sql`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId}`).length, 2, 'one part taken, a document of three');
    await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`;
});

// @lesson -- red with the account closed at each attempt (erasureRunner.ts, eraseByAccount, taken.closed): the drain began again at each, and never ended.
test('an account is closed once: a step stopped after its closing runs again from the closing its record keeps', WAITS, async (t) => {
    const w = await stageWorld(s);
    await writerRemoved(s, w);
    const erasureId = await confirmed(w, w.writer);
    const claim = (await claimPersonErasure(s.db, START, randomUUID(), 1_000))!;
    const closed = await closeAccount(s.db, claim, w.writer, () => START);
    assert.deepEqual([closed.at, (closed.epoch ?? 0) > 0], [START, true]);
    const clock = { at: START + 60_000 };
    const made = runner(t, () => clock.at);
    assert.equal(await made.pass(), 1, 'the first\'s lease ended, the erasure taken again');
    const waiting = await recordOf(w.projectId, erasureId);
    assert.deepEqual([waiting.epoch, waiting.available_at.getTime()], [String(closed.epoch), START + WRITES_OVER_MS], 'the epoch and the instant of the first closing');
});

test('the parts of a writer\'s rows are every table of the schema that names a writer\'s namespace or who sent a row, but the audits, those her documents\' deletion reaches and the counts their units\' trigger keeps', async () => {
    const named = (await s.sql<Array<{ table_name: string }>>`SELECT DISTINCT c.relname AS table_name FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        WHERE c.relnamespace = 'core'::pg_catalog.regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND NOT a.attisdropped
            AND a.attname IN ('owner_kind', 'created_by_kind', 'audience_owner_kind', 'actor_kind')
        ORDER BY 1`).map((r) => r.table_name);
    // The audits name who acted for their year, whatever is erased.
    const derived = ['audit_logs', 'deletion_audits', 'passage_lexicon', 'release_audits', 'tier3_namespaces', 'vocabulary_counts', 'vocabulary_parts', 'vocabulary_units'];
    assert.deepEqual(named.filter((table) => !derived.includes(table)), Object.keys(WRITER_PARTS).sort(), 'a table that names a writer is a part, or derived of one');
    // A namespace's owner is its write's family, never a person (tier3_namespaces_owner_chk): her writes' go with the rows that name them.
    const ids = await admitted(s, await stageWorld(s), { content: 'TEST A page.' });
    const [ns] = await s.sql`SELECT owner_kind FROM core.tier3_namespaces WHERE memory_id = ${ids.memoryId}`;
    assert.equal(ns?.owner_kind, 'family');
});
