// The name an erasure needs past the Space that wrote it, through the product on the real database: the sealed routes, the masker's own server
// behind the core's channel, the worker's stages, the runner of the deletions and the runner of the erasures. A page names her under a tag in one
// Space, the only one that holds her sealed canonical; a page of another Space shows her name in clear, as a masker under a profile that leaves
// names answers it, her key on its row. The first Space deleted as its route deletes it and purged, her erasure finds her name in the other all
// the same, and what was kept for it goes with her; kept while that page keys her, let go after it, and never where no text does; kept while an
// administrator's text, which holds no key, names her in clear, which her erasure then writes out; her value taken out of the registry with nothing
// kept of it, her erasure is never done. Two maskers behind the core's one address, each with books of its own: an operation's last call that reaches the
// other is refused there, and the core begins the operation again, done where its next try stays on one masker and put off where none does,
// nothing written twice nor lost. Neither service's suite, since it runs both. Every value is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SERVICE_IDENTITY, type TurnWrite } from '../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { createCoreLogger } from '../../services/core/src/log/coreLogger.ts';
import { MaskerRefused, createMaskerChannel, type MaskerChannel } from '../../services/core/src/masker/channel.ts';
import { keptBy, keptRow } from '../../services/core/src/masker/testing/untold.ts';
import { DELETION_KEPT_MS, deleteSpace } from '../../services/core/src/repositories/deletions.ts';
import { BOOK_ATTEMPTS, checkKept, type KeepNames } from '../../services/core/src/repositories/erasureMaterial.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { insertEpochWrap } from '../../services/core/src/repositories/enclaveWraps.ts';
import { sessionProof } from '../../services/core/src/repositories/testing/classesWorld.ts';
import { standingIn } from '../../services/core/src/repositories/testing/columnScan.ts';
import { lockWaits } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { createDeletionRunner, type DeletionRunnerOptions } from '../../services/core/src/worker/deletionRunner.ts';
import type { ErasureRunnerOptions } from '../../services/core/src/worker/erasureRunner.ts';
import { manualScheduler, storeOf } from '../../services/masker/src/custody/testing/material.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { chatDouble } from '../../services/masker/src/model/testing/chatDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import { startMaskerServer } from '../../services/masker/src/server/server.ts';
import { erasureKey, pieceKey } from '../../services/masker/src/tags/erasure.ts';
import { forgetTagKeys } from '../../services/masker/src/tags/keys.ts';
import { confirmedErasure } from '../sealed/testing/erasures.ts';
import { PROJECT, SPACE, SUBJECT, TARGET, newMemoryId, sealedWorld, type SealedWorld } from '../sealed/testing/world.ts';

const NAME = 'Zelvian Corvaux';
const CANONICAL = 'zelvian corvaux';
const ARCHIVE = spaceIdOf('archive');

/** The model, which reads her name but in the archive's page: what the masker answers for that page is its text in clear. */
function reader(): NerPort {
    const reads = nerDouble({ names: [{ surface: NAME, category: 'person' }] });
    return { ...reads, detect: async (texts, signal) => (await reads.detect(texts, signal)).map((spans, i) => (texts[i]!.includes('archive') ? [] : spans)) };
}

/**
 * The lessons' world, its worker closed: her name under a tag in the first Space, the one that holds her sealed canonical, and in clear in the
 * archive's page, her key on its row. Her identity, and what the archive's rows, her values and the kept canonicals are.
 */
async function archived(t: TestContext) {
    const w = await sealedWorld(t, { ner: reader() });
    const { scratch: s, database } = w.h;
    const epoch = w.masker.custody.mintSpaceEpochKey(PROJECT, ARCHIVE);
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${ARCHIVE}, 'Archive')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, ${ARCHIVE}, ${SUBJECT}, 'owner')`;
    await insertEpochWrap(database.db, { projectId: PROJECT, clusterId: ARCHIVE, epoch: epoch.counter, keyId: epoch.kid, ciphertext: epoch.blob });
    const session = await w.signIn();
    const worker = await w.worker(t);
    assert.equal((await w.ingest(session, `TEST ${NAME} signed the lease.`)).status, 202);
    const keys = w.rootKeys();
    t.after(() => forgetTagKeys(keys));
    w.hooks.answered = (answer) => ({ ...answer, erasureKeys: [erasureKey(keys, CANONICAL)], pieceKeys: CANONICAL.split(' ').map((word) => pieceKey(keys, word)) });
    const idempotencyKey = randomUUID();
    const memoryId = newMemoryId();
    const envelope = await w.seal(session.bearer, { memoryId, content: `TEST The statement of ${NAME} is in this archive.` }, { spaces: [ARCHIVE], idempotencyKey });
    const paged = await w.post({ bearer: session.bearer, envelope, idempotencyKey, key: session.key, target: TARGET.replace(SPACE, ARCHIVE) });
    assert.equal(paged.status, 202, JSON.stringify(paged.body));
    await worker.settled();
    await worker.close();
    const her = w.identityOfName('PERSON', NAME);
    const texts = async () => (await s.sql<Array<{ text: string; keyed: boolean }>>`SELECT p.text, cardinality(p.erasure_keys) > 0 AS keyed FROM core.passages p JOIN core.documents d
        ON d.project_id = p.project_id AND d.document_id = p.document_id WHERE p.project_id = ${PROJECT} AND d.cluster_id = ${ARCHIVE}`).map((row) => [row.text, row.keyed]);
    const values = async () => (await s.sql<Array<{ cluster_id: string }>>`SELECT cluster_id FROM core.entity_values WHERE project_id = ${PROJECT} AND entity_id = ${her}`).map((row) => row.cluster_id);
    const kept = async () => (await s.sql<Array<{ entity_id: string }>>`SELECT entity_id FROM core.entity_canonicals WHERE project_id = ${PROJECT} AND sealed IS NOT NULL`).map((row) => row.entity_id);
    assert.deepEqual([await texts(), await values(), await kept()], [[[`TEST The statement of ${NAME} is in this archive.`, true]], [SPACE], []],
        'the control: her name in clear in the archive, her canonical sealed in the first Space alone');
    return { w, her, texts, values, kept, session, memoryId };
}

/** The rows of the names the project keeps past their Spaces: each its id, and whether its canonical is sealed there or it is keyless. */
const keptRows = async (w: Awaited<ReturnType<typeof sealedWorld>>) => (await w.h.scratch.sql<Array<{ entity_id: string; sealed: boolean }>>`SELECT entity_id,
    sealed IS NOT NULL AS sealed FROM core.entity_canonicals WHERE project_id = ${PROJECT} ORDER BY entity_id`).map((row) => [row.entity_id, row.sealed]);

/** The first Space deleted as its route deletes it, purged by the deletions' runner, which asks `masker` and the lesson then passes again: the runner. */
async function firstSpaceGone(t: TestContext, w: Awaited<ReturnType<typeof sealedWorld>>, masker: DeletionRunnerOptions['masker'] = w.channel) {
    const { scratch: s, database } = w.h;
    const at = w.h.clock.now();
    assert.equal((await deleteSpace(database.db, await sessionProof(s, 'owner', 'admin', at), PROJECT, SPACE, at)).deleted, true);
    const deletions = createDeletionRunner({ database, masker, now: () => Math.max(Date.now(), at) + DELETION_KEPT_MS + 1_000 });
    t.after(() => deletions.close());
    assert.equal(await deletions.pass(), 1, 'the Space purged whole');
    return deletions;
}

// @lesson -- red with a Space's purge keeping no name (deletions.ts, spaceStep; erasureMaterial.ts, takeSpaceValues): her erasure has no key of her
// name; red with the wraps purged before the values (SPACE_ROWS): nothing opens her canonical, and the Space stays; and red with a kept
// canonical her erasure does not read (readHandleMaterial): her name in clear stands where it stood.
test('her name in clear in a Space goes at her erasure after the deletion of the one Space that held her sealed canonical: the masker keeps it past its purge, and what it kept goes with her identity', { timeout: 120_000 }, async (t) => {
    const { w, her, texts, values, kept } = await archived(t);
    const { scratch: s, database } = w.h;
    const at = w.h.clock.now();
    assert.equal((await deleteSpace(database.db, await sessionProof(s, 'owner', 'admin', at), PROJECT, SPACE, at)).deleted, true);
    const deletions = createDeletionRunner({ database, masker: w.channel, now: () => Math.max(Date.now(), at) + DELETION_KEPT_MS + 1_000 });
    t.after(() => deletions.close());
    assert.equal(await deletions.pass(), 1, 'the Space purged whole');
    assert.deepEqual([await values(), await kept()], [[], [her]], 'no value of hers left, her canonical kept');

    await (await confirmedErasure(t, w, [her])).runner.pass();
    assert.deepEqual([await texts(), await kept()], [[['TEST The statement of [REDACTED] is in this archive.', false]], []], 'her name written out of the archive, and what was kept of it gone');
    assert.deepEqual(await standingIn(s, [NAME, CANONICAL, her], PROJECT), []);
    const calls = w.maskerLines.join('').split('\n').filter((line) => line.includes('"erasure_')).map((line) => JSON.parse(line) as { call: string; status: number; identities?: number });
    assert.deepEqual(calls.filter(({ call }) => call === 'erasure_keep' || call === 'erasure_handles').map(({ call, status, identities }) => [call, status, identities]),
        [['erasure_keep', 200, 1], ['erasure_handles', 200, 1]]);
});

// @lesson -- red with a purge that keeps a name no text of its project holds a key of (erasureMaterial.ts, takeSpaceValues, keptOf; calls/erasure.ts,
// erasureKeep, keysHolding): her canonical stays sealed past every text that named her, the masker able to open it; and red with no row left of her name
// (takeSpaceValues, the keyless rows): her erasure is never done, handles_missing.
test('her only Space deleted and purged, no text of the project holding a key of her name: no canonical of hers is kept, her name keyless, and her erasure goes to its end', { timeout: 120_000 }, async (t) => {
    const w = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const s = w.h.scratch;
    const session = await w.signIn();
    const worker = await w.worker(t);
    assert.equal((await w.ingest(session, `TEST ${NAME} signed the lease.`)).status, 202);
    await worker.settled();
    await worker.close();
    const her = w.identityOfName('PERSON', NAME);
    await firstSpaceGone(t, w);
    assert.deepEqual(await keptRows(w), [[her, false]], 'her name kept keyless, nothing of her canonical');
    await (await confirmedErasure(t, w, [her])).runner.pass();
    const [record] = await s.sql<Array<{ finished: boolean; last_failure: string | null }>>`SELECT finished_at IS NOT NULL AS finished, last_failure FROM core.person_erasures WHERE project_id = ${PROJECT}`;
    assert.deepEqual([record, await keptRows(w)], [{ finished: true, last_failure: null }, []], 'her erasure done, her row gone with her identity');
});

// @lesson -- red with a keeping handed no administrator's text, a purge's or a check's (erasureMaterial.ts, takeSpaceValues, checkKept, keptOf):
// her name, which no text keys, goes keyless, and her erasure, with no key of it, reads no text and says it finished, her name in clear in the project's
// name and in a Space's name and description.
test('her only Space deleted and purged, her name in clear in the project\'s name and in another Space\'s name and description, which hold no key: her canonical is kept past the purge and past its check, and her erasure writes her name out of each and finishes', { timeout: 120_000 }, async (t) => {
    const w = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const s = w.h.scratch;
    const session = await w.signIn();
    const worker = await w.worker(t);
    assert.equal((await w.ingest(session, `TEST ${NAME} signed the lease.`)).status, 202);
    await worker.settled();
    await worker.close();
    const her = w.identityOfName('PERSON', NAME);
    await s.sql`UPDATE core.projects SET project_name = ${`TEST The estate of ${NAME}`} WHERE project_id = ${PROJECT}`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, description) VALUES (${PROJECT}, ${ARCHIVE}, ${`TEST Ledger of ${NAME}`}, ${`TEST Kept by ${NAME}.`}),
        (${PROJECT}, ${spaceIdOf('spare')}, 'TEST Spare', NULL)`;
    const administered = async () => [...(await s.sql<Array<{ t: string }>>`SELECT project_name AS t FROM core.projects WHERE project_id = ${PROJECT}`).map((row) => row.t),
        ...(await s.sql<Array<{ n: string; d: string }>>`SELECT cluster_name AS n, description AS d FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${ARCHIVE}`)
            .flatMap((row) => [row.n, row.d])];
    // The texts each keeping's parts hand the masker, by operation.
    const handed: string[][] = [];
    const masker: DeletionRunnerOptions['masker'] = { ...w.channel, erasureKeepPart: (request, ...rest) => {
        if (request.part === 0) handed.push([]);
        else handed[handed.length - 1]!.push(...request.texts);
        return w.channel.erasureKeepPart(request, ...rest);
    } };
    const texts = async () => (await s.sql<Array<{ text: string | null }>>`SELECT project_name AS text FROM core.projects WHERE project_id = ${PROJECT} UNION SELECT cluster_name
        FROM core.clusters WHERE project_id = ${PROJECT} UNION SELECT description FROM core.clusters WHERE project_id = ${PROJECT} UNION SELECT name FROM core.apps
        WHERE project_id = ${PROJECT} UNION SELECT name FROM core.api_keys WHERE project_id = ${PROJECT}`).flatMap((row) => (row.text === null ? [] : [row.text])).sort();
    const before = await texts();
    const deletions = await firstSpaceGone(t, w, masker);
    const after = await texts();
    await deletions.pass();
    const checked = (await s.sql<Array<{ checked: boolean }>>`SELECT k.checked = i.deletions AS checked FROM core.entity_canonicals k JOIN core.identity_steps i
        ON i.project_id = k.project_id WHERE k.project_id = ${PROJECT}`).map((row) => row.checked);
    assert.deepEqual([await keptRows(w), checked], [[[her, true]], [true]], 'kept past the purge, and checked once the purge counted');
    assert.deepEqual(handed.map((texts) => [...texts].sort()), [before, after], 'the purge and its check each hand the masker every text an administrator wrote, and none other');
    await (await confirmedErasure(t, w, [her])).runner.pass();
    const [record] = await s.sql<Array<{ finished: boolean; last_failure: string | null }>>`SELECT finished_at IS NOT NULL AS finished, last_failure FROM core.person_erasures WHERE project_id = ${PROJECT}`;
    assert.deepEqual([record, await administered(), await keptRows(w)],
        [{ finished: true, last_failure: null }, ['TEST The estate of [REDACTED]', 'TEST Ledger of [REDACTED]', 'TEST Kept by [REDACTED].'], []], 'her name written out of each, her erasure done');
});

// @lesson -- red with a kept canonical never let go (deletionRunner.ts, check; erasureMaterial.ts, checkKept), or with a document's deletion counted
// among none (stepAsks.ts, batchAdded, deletions): her canonical outlives the last text that keys it, sealed, until her erasure or her project's end.
test('her canonical kept while the archive\'s page keys her goes once that document is deleted as its route deletes it: the deletions\' runner keeps her name keyless at its next look', { timeout: 120_000 }, async (t) => {
    const { w, her } = await archived(t);
    const deletions = await firstSpaceGone(t, w);
    await deletions.pass();
    assert.deepEqual(await keptRows(w), [[her, true]], 'the control: kept, and checked once the purge counted, while the archive\'s page keys her');
    const [archive] = await w.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE project_id = ${PROJECT} AND cluster_id = ${ARCHIVE}`;
    assert.equal((await eraseDocument(w.h.database.db, { projectId: PROJECT, documentId: archive!.document_id })).erased, true);
    await deletions.pass();
    assert.deepEqual(await keptRows(w), [[her, false]]);
});

// @lesson -- red with a document's new version counted among no deletion of its project's texts (documentStages.ts, enqueueNext's `counted`): her
// canonical, kept for the archive's page, stays sealed once a new version of the archive's document leaves her passage out.
test('her canonical kept while the archive\'s page keys her goes once a new version of that document leaves her passage out: the deletions\' runner keeps her name keyless at its next look', { timeout: 120_000 }, async (t) => {
    const { w, her, texts, session, memoryId } = await archived(t);
    const deletions = await firstSpaceGone(t, w);
    await deletions.pass();
    assert.deepEqual(await keptRows(w), [[her, true]], 'the control: kept, and checked once the purge counted, while the archive\'s page keys her');
    delete w.hooks.answered;
    const worker = await w.worker(t);
    const idempotencyKey = randomUUID();
    const envelope = await w.seal(session.bearer, { memoryId, content: 'TEST The statement is in this archive no more.' }, { spaces: [ARCHIVE], idempotencyKey });
    assert.equal((await w.post({ bearer: session.bearer, envelope, idempotencyKey, key: session.key, target: TARGET.replace(SPACE, ARCHIVE) })).status, 202);
    await worker.settled();
    await worker.close();
    assert.deepEqual(await texts(), [['TEST The statement is in this archive no more.', false]], 'the control: the new version, her passage left out');
    await deletions.pass();
    assert.deepEqual(await keptRows(w), [[her, false]]);
});

// @lesson -- red with a Space's purge counted among no deletion of its project's texts (stepAsks.ts, askedStep, deletions): her canonical, kept for the
// archive's page, stays sealed once the archive is deleted and purged with it.
test('her canonical kept while the archive\'s page keys her goes once the archive is deleted and purged: the same pass of the deletions\' runner keeps her name keyless', { timeout: 120_000 }, async (t) => {
    const { w, her } = await archived(t);
    const deletions = await firstSpaceGone(t, w);
    const at = w.h.clock.now();
    assert.equal((await deleteSpace(w.h.database.db, await sessionProof(w.h.scratch, 'owner', 'admin', at), PROJECT, ARCHIVE, at)).deleted, true);
    assert.equal(await deletions.pass(), 1, 'the archive purged whole');
    assert.deepEqual(await keptRows(w), [[her, false]]);
});

// @lesson -- red with an erasure that goes on with no key of a name of hers, her one sealed value gone and nothing kept of it (erasureRunner.ts,
// eraseByIdentities, ErasureHandlesMissing): it says it is done, her name in clear in the archive and its key on its row.
test('her erasure, the one sealed value of her name taken out of the registry and nothing kept of it, is never done while that name stands in clear in a Space: handles_missing at each try, the masker asked nothing, the name and its key where they stood', { timeout: 120_000 }, async (t) => {
    const { w, her, texts, values, kept } = await archived(t);
    const s = w.h.scratch;
    await s.sql`DELETE FROM core.entity_values WHERE project_id = ${PROJECT} AND entity_id = ${her}`;
    assert.deepEqual([await values(), await kept()], [[], []], 'no sealed canonical of her name left, in a Space or kept');
    const { once } = await confirmedErasure(t, w, [her]);
    for (const attempts of [1, 2]) {
        assert.equal(await once(), 1, 'her erasure taken');
        const [record] = await s.sql<Array<{ finished: boolean; step: number; attempts: number; last_failure: string | null; due: Date }>>`SELECT finished_at IS NOT NULL AS finished,
            step, attempts, last_failure, available_at AS due FROM core.person_erasures WHERE project_id = ${PROJECT}`;
        assert.deepEqual([record!.finished, record!.step, record!.attempts, record!.last_failure], [false, 0, attempts, 'handles_missing']);
        w.h.clock.advance(Math.max(0, record!.due.getTime() - w.h.clock.now()));
    }
    assert.deepEqual(await texts(), [[`TEST The statement of ${NAME} is in this archive.`, true]], 'her name in clear in the archive and its key where they stood');
    assert.deepEqual(w.maskerLines.join('').split('\n').filter((line) => line.includes('"erasure_')), [], 'the masker asked nothing of her erasure');
});

// @lesson -- red with a check of the names kept that lets a name go on what a reading under no hold found (services/core/src/repositories/erasureMaterial.ts,
// checkKept): a turn written while the lots were read, its row keying a name in a thread the lots had read past, committed beside the check, which let the name
// go as one no text holds; and red with that reading under the mark (keptHeld): the turn waited for the check.
test('a turn whose row keys a name kept, written while a check of the names kept reads the keys of the project\'s texts under no hold, is written at once; the check reads the keys again under the mark and keeps the name', { timeout: 120_000 }, async (t) => {
    const w = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const s = w.h.scratch;
    const session = await w.signIn();
    const worker = await w.worker(t);
    assert.equal((await w.ingest(session, 'TEST The lease of the boathouse was signed in March.')).status, 202);
    await worker.settled();
    await worker.close();
    // A name kept past its Space, owed a check, and the key of it the turn's row holds, as a masker under a profile that leaves it in clear answers.
    const [id, key] = ['c4'.repeat(8), `ek1_${'c4'.repeat(32)}`];
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${PROJECT}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${PROJECT}, ${id}, ${Buffer.from(keptRow(id), 'base64url')}, 0)`;
    await s.sql`INSERT INTO core.identity_steps AS i (project_id, available_at, deletions, kept_checked) VALUES (${PROJECT}, now(), 1, 0)
        ON CONFLICT (project_id) DO UPDATE SET deletions = 1, kept_checked = 0`;
    const conversationId = await w.conversation(session);
    w.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('TEST It was signed in March.', [1])) } : undefined);
    w.hooks.onTurn = async (_request, answer) => { (answer.write as { erasureKeys: TurnWrite['erasureKeys'] }).erasureKeys = [key]; };
    let turn: ReturnType<typeof w.chatted> | null = null;
    let written = 'not asked';
    // The masker double keeps the name where a key it is handed is its key. At its first ask, every lot read, the turn comes.
    const keep = keptBy(async (request) => {
        if (turn === null) {
            const sent = w.chatted(session, conversationId, { text: 'When was the lease signed?' });
            turn = sent;
            written = await Promise.race([lockWaits(t, s, 1, 'the turn\'s write, while the check reads under no hold', sent).then(() => 'waits', () => 'went past'),
                sent.then(() => 'went past', () => 'went past')]);
        }
        return { identities: request.keys.includes(key) ? request.identities.map((i) => ({ id: i.id, sealed: 'kept' in i ? i.kept : keptRow(i.id) })) : [] };
    });
    assert.deepEqual([await checkKept(w.h.database.db, keep, { projectId: PROJECT, deletions: '1', attempts: 0 }), written], [{ checked: 1, gone: 0 }, 'went past'],
        'the name kept by the key the turn wrote, read again under the mark, the turn written at once');
    const answered = await turn!;
    assert.equal(answered.answer.status, 200, JSON.stringify(answered.answer.body));
    const rows = await s.sql<Array<{ keys: string[] }>>`SELECT erasure_keys AS keys FROM core.conversation_messages WHERE project_id = ${PROJECT} AND conversation_id = ${conversationId}
        AND role = 'turn'`;
    assert.deepEqual(rows.map((row) => row.keys), [[key]], 'the turn written whole, its key on its row');
    assert.deepEqual(await keptRows(w), [[id, true]], 'the name kept');
});

/** The erasure's calls a masker's lines say it answered, in their order: each its call, its status and its refusal, and what it kept. */
const erasureLines = (written: readonly string[]) => written.join('').split('\n').filter((line) => line.includes('"erasure_'))
    .map((line) => JSON.parse(line) as { readonly call: string; readonly status: number; readonly refusal?: string; readonly identities?: number; readonly kept?: number });

/**
 * A second masker over the world's custody, as a deploy's second replica behind the core's one address: books and lines of its own, and the core's channel to
 * it, on an authority of its own.
 */
async function secondMasker(t: TestContext, w: SealedWorld): Promise<{ readonly channel: MaskerChannel; readonly lines: () => ReturnType<typeof erasureLines> }> {
    const authority = testAuthority('TEST second masker authority');
    const written: string[] = [];
    const masker = await startMaskerServer({
        store: storeOf(w.material.text), anchor: w.anchor.spec, clock: w.h.clock.now, scheduler: manualScheduler(), ner: nerDouble(), judge: judgeDouble(), chat: chatDouble(),
        tls: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, sink: { write: (text: string) => { written.push(text); } }, port: 0,
    });
    t.after(() => masker.close());
    const channel = createMaskerChannel({ origin: `https://127.0.0.1:${masker.port}`, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
    return { channel, lines: () => erasureLines(written) };
}

/**
 * The calls of the operations a lesson routes, as the core sent them: each its operation's place among those begun, its part or its last call, the masker it
 * went to, and the statements and round trips the core had made before it.
 */
function routed(w: SealedWorld) {
    const operations: string[] = [];
    const sent: Array<{ readonly operation: number; readonly part: number | 'last'; readonly to: 'first' | 'second'; readonly statements: number; readonly roundTrips: number }> = [];
    return {
        operations, sent,
        record(operation: string, part: number | 'last', to: 'first' | 'second'): void {
            if (!operations.includes(operation)) operations.push(operation);
            sent.push({ operation: operations.indexOf(operation), part, to, statements: w.h.log.statements().length, roundTrips: w.h.relay!.counts().roundTrips });
        },
        /** Each operation's calls in their order: its part, or `last`, and the masker it went to. */
        tries: () => operations.map((_, k) => sent.filter((call) => call.operation === k).map(({ part, to }) => `${part} ${to}`)),
        at: (k: number, part: number | 'last') => sent.find((call) => call.operation === k && call.part === part)!,
    };
}

/**
 * Operation `a`, refused at its last call, begun again as `b`: no statement between that refusal and `b`'s first part, and `b`'s reading `a`'s again, its statements
 * and its round trips the same. What the restart cost: `a`'s calls, and its reading's statements and round trips.
 */
function restarted(w: SealedWorld, route: ReturnType<typeof routed>, a: number, b: number) {
    const statements = w.h.log.statements();
    const reading = (k: number) => statements.slice(route.at(k, 0).statements, route.at(k, 'last').statements);
    const trips = (k: number) => route.at(k, 'last').roundTrips - route.at(k, 0).roundTrips;
    assert.deepEqual(statements.slice(route.at(a, 'last').statements, route.at(b, 0).statements), [], 'begun again at once: no statement between, no put-off');
    assert.deepEqual([reading(b), trips(b)], [reading(a), trips(a)], 'every lot read again: its statements and its round trips the same');
    return { calls: route.sent.filter((call) => call.operation === a).length, statements: reading(a).length, roundTrips: trips(a) };
}

// @lesson -- red with a keeping's last call that a masker holding no book of it answers as though its parts held nothing (services/masker/src/calls/erasureBook.ts,
// take): her canonical went with her last value, kept nowhere; red with that refusal taken as the masker's failure, or the keeping begun again under its own id
// (erasureMaterial.ts, underOperation): her Space's purge put off at each operation whose last call a balancer sent to another masker than its parts.
test('a purge\'s keeping whose last call reaches a second masker is refused step_parts_missing there and begun again from part 0 under another id: put off as the masker unavailable after BOOK_ATTEMPTS tries that each change masker, nothing taken nor kept; done in the same pass where its next try stays on one, her name kept once, at the cost of its reading again', { timeout: 120_000 }, async (t) => {
    const { w, her, values, kept } = await archived(t);
    const second = await secondMasker(t, w);
    const route = routed(w);
    // How many last calls from here on go to the second masker: every one, then the next alone.
    let moved = Infinity;
    const masker: DeletionRunnerOptions['masker'] = { ...w.channel,
        erasureKeepPart: (request, ...rest) => {
            route.record(request.operation, request.part, 'first');
            return w.channel.erasureKeepPart(request, ...rest);
        },
        erasureKeep: (request, ...rest) => {
            const to = moved > 0 ? 'second' : 'first';
            moved -= 1;
            route.record(request.operation, 'last', to);
            return (to === 'second' ? second.channel : w.channel).erasureKeep(request, ...rest);
        } };
    const lines: Array<Record<string, unknown>> = [];
    const at = w.h.clock.now();
    assert.equal((await deleteSpace(w.h.database.db, await sessionProof(w.h.scratch, 'owner', 'admin', at), PROJECT, SPACE, at)).deleted, true);
    let now = Math.max(Date.now(), at) + DELETION_KEPT_MS + 1_000;
    const deletions = createDeletionRunner({ database: w.h.database, masker, now: () => now,
        logger: createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } }) });
    t.after(() => deletions.close());
    assert.equal(await deletions.pass(), 0, 'its Space not purged whole');
    const first = route.tries()[0]!;
    assert.ok(first.length >= 3 && first.every((call, i) => call === (i < first.length - 1 ? `${i} first` : 'last second')),
        `the control: its names registered and its texts and keys in a part at least on the first masker, its last call on the second: ${first.join(', ')}`);
    assert.deepEqual(route.tries(), Array(BOOK_ATTEMPTS).fill(first), 'each try begun again from part 0 under an id of its own');
    assert.deepEqual(second.lines().map(({ call, status, refusal }) => [call, status, refusal]), Array(BOOK_ATTEMPTS).fill(['erasure_keep', 422, 'step_parts_missing']),
        'refused by the masker that holds no book of it');
    assert.deepEqual(lines.map(({ message, work, reason, attempts }) => [message, work, reason, attempts]), [['work_put_off', 'space_deletion', 'masker_unavailable', 1]]);
    assert.deepEqual([await values(), await kept()], [[SPACE], []], 'nothing taken nor kept: her value where it stood');

    const [{ due }] = await w.h.scratch.sql<Array<{ due: Date }>>`SELECT purge_available_at AS due FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    now = due.getTime();
    moved = 1;
    const mark = w.h.log.statements().length;
    assert.equal(await deletions.pass(), 1, 'its Space purged whole in the same pass');
    assert.deepEqual(route.tries().slice(BOOK_ATTEMPTS), [first, [...first.slice(0, -1), 'last first']], 'its next try begun again from part 0 under another id, all of it on the first masker');
    const cost = restarted(w, route, BOOK_ATTEMPTS, BOOK_ATTEMPTS + 1);
    assert.ok(cost.statements > 0 && cost.roundTrips > 0, `the control: a try's reading, ${cost.calls} calls, ${cost.statements} statements, ${cost.roundTrips} round trips`);
    const keeps = erasureLines(w.maskerLines).filter(({ call }) => call === 'erasure_keep').map(({ status, identities, kept: n }) => [status, identities, n]);
    assert.deepEqual([keeps, second.lines().length], [[[200, 1, 1]], BOOK_ATTEMPTS + 1], 'the names kept answered once, by the masker that held the parts');
    assert.deepEqual([await values(), await kept()], [[], [her]], 'her value taken, her canonical kept');
    assert.equal(w.h.log.statements().slice(mark).filter((statement) => statement.includes('INSERT INTO core.entity_canonicals')).length, 1, 'written once');
    // Each try's book held whole on the first masker past its refusal elsewhere, until HELD_MS: asked its last call, it answers it once.
    const book = { workspace: PROJECT, operation: route.operations[0]!, parts: first.length - 2 };
    assert.deepEqual((await w.channel.erasureKeep(book, new AbortController().signal)).identities.map(({ id }) => id), [her], 'the control: its parts whole on the first masker');
    await assert.rejects(w.channel.erasureKeep(book, new AbortController().signal), (error) => error instanceof MaskerRefused && error.refusal === 'step_parts_missing');
});

// @lesson -- red with a reading's rewrite that a masker holding no book of it refuses taken as the masker's failure (services/core/src/worker/erasureRunner.ts,
// `beside`; erasureMaterial.ts, underOperation): her erasure put off at each reading whose rewrite a balancer sent to another masker than its parts.
test('her erasure\'s reading of the names beside an administrator\'s text, whose rewrite reaches a second masker, is refused step_parts_missing there and begun again at once from part 0 under another id: her erasure ends, the text written once, at the cost of the reading again', { timeout: 120_000 }, async (t) => {
    const w = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const s = w.h.scratch;
    const session = await w.signIn();
    const worker = await w.worker(t);
    assert.equal((await w.ingest(session, `TEST ${NAME} signed the lease.`)).status, 202);
    await worker.settled();
    await worker.close();
    const her = w.identityOfName('PERSON', NAME);
    await s.sql`UPDATE core.projects SET project_name = ${`TEST The estate of ${NAME}`} WHERE project_id = ${PROJECT}`;
    // Another name whole in clear on the project's passage, its key on the row: what the reading hands the masker in a part.
    await s.sql`UPDATE core.passages SET erasure_keys = ARRAY[${`ek1_${'a2'.repeat(32)}`}] WHERE project_id = ${PROJECT}`;
    const second = await secondMasker(t, w);
    const route = routed(w);
    let moved = 1;
    const masker: ErasureRunnerOptions['masker'] = { ...w.channel,
        erasureOthers: (request, ...rest) => {
            route.record(request.operation, request.part, 'first');
            return w.channel.erasureOthers(request, ...rest);
        },
        erasureRewrite: (request, ...rest) => {
            if (request.staged === null) return w.channel.erasureRewrite(request, ...rest);
            const to = moved > 0 ? 'second' : 'first';
            moved -= 1;
            route.record(request.staged.operation, 'last', to);
            return (to === 'second' ? second.channel : w.channel).erasureRewrite(request, ...rest);
        } };
    const mark = w.h.log.statements().length;
    await (await confirmedErasure(t, w, [her], { masker })).runner.pass();
    const [record] = await s.sql<Array<{ finished: boolean; last_failure: string | null }>>`SELECT finished_at IS NOT NULL AS finished, last_failure FROM core.person_erasures
        WHERE project_id = ${PROJECT}`;
    const [{ name }] = await s.sql<Array<{ name: string }>>`SELECT project_name AS name FROM core.projects WHERE project_id = ${PROJECT}`;
    assert.deepEqual([record, name], [{ finished: true, last_failure: null }, 'TEST The estate of [REDACTED]'], 'her erasure done, her name written out of the project\'s');
    const [away = [], stayed, ...later] = route.tries();
    assert.ok(away.length >= 3 && away.every((call, i) => call === (i < away.length - 1 ? `${i} first` : 'last second')),
        `the control: its texts registered and the other name's key in a part on the first masker, its rewrite on the second: ${away.join(', ')}`);
    assert.deepEqual(stayed, [...away.slice(0, -1), 'last first'], 'begun again from part 0 under another id, all of it on the first masker');
    assert.ok(later.every((calls) => calls.every((call) => call.endsWith(' first'))), 'the control: her erasure\'s later readings, on the first masker alone');
    assert.deepEqual(second.lines().map(({ call, status, refusal }) => [call, status, refusal]), [['erasure_rewrite', 422, 'step_parts_missing']],
        'refused by the masker that holds no book of it');
    const cost = restarted(w, route, 0, 1);
    assert.ok(cost.statements > 0 && cost.roundTrips > 0, `the control: a reading, ${cost.calls} calls, ${cost.statements} statements, ${cost.roundTrips} round trips`);
    assert.equal(w.h.log.statements().slice(mark).filter((statement) => statement.includes('UPDATE core.projects x SET project_name')).length, 1, 'written once');
});
