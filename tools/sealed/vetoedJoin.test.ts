// An administrator's veto against the page's coreference, through the product: the veto published by its route, then a new write, a
// question, a write whose masking the veto's publication comes between, and a class an administrator linked, on the real database, the
// masker and its NER's double, the judge a double that links nothing, so that only the page's rule could join the two. Before the veto,
// the page's rule writes the surname under the full name's identity; after it, the surname keeps its own, beside any full name of the
// vetoed one's class; a write masked before it is refused at its first stage, masked_before_a_veto. Every name is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import type { QuestionMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { createIdentityRoutes } from '../../services/core/src/http/identityRoutes.ts';
import { createRequestProofVerifier, REQUEST_PROOF_HEADER } from '../../services/core/src/http/requestProof.ts';
import { createRequestListener, startHttpServer } from '../../services/core/src/http/server.ts';
import { builtSurface } from '../../services/core/src/http/testing/refusals.ts';
import { CONFIGURED_ORIGINS, ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const NAMES = ['Alice Merton', 'Alice J. Merton', 'Merton'].map((surface) => ({ surface, category: 'person' as const }));
const MET = 'Alice Merton met Merton, the carpenter, who is another person.';

/** A world of the two persons, each written by a page of their own, so that both identities are the registry's before any veto. */
async function world(t: TestContext) {
    const w = await sealedWorld(t, { double: { names: NAMES }, judge: judgeDouble({ score: () => 0 }) });
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of ['Alice Merton audited the accounts.', 'Merton is a carpenter, another person.']) assert.equal((await w.ingest(session, text)).status, 202);
    await worker.settled();
    return { w, session, worker, alice: w.identityOfName('PERSON', 'Alice Merton'), merton: w.identityOfName('PERSON', 'Merton') };
}

/** The veto, or the link, of two identities, published by the administrator's route as a client sends it: its answer's status. */
async function veto(t: TestContext, w: SealedWorld, a: string, b: string, kind: 'vetoes' | 'links' = 'vetoes'): Promise<number> {
    const handlers = createIdentityRoutes({ database: w.h.database, masker: w.channel, now: w.h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: w.h.clock.now }) });
    const listener = createRequestListener({ plane: 'core', surface: builtSurface(Object.keys(handlers)), handlers, timer: w.h.timer, clock: w.h.clock.now });
    const server = await startHttpServer(listener, { port: 0 });
    t.after(() => server.close());
    const admin = await w.h.signIn('owner', { use: 'admin' });
    const target = `/v1/projects/${PROJECT}/identity-${kind}`;
    const [identity, other] = [a, b].sort();
    const body = JSON.stringify({ identity, other });
    const headers = { 'idempotency-key': randomUUID(), 'content-type': 'application/json' };
    const proof = await w.h.proofFor(admin.bearer, 'POST', target, { body, headers });
    const response = await fetch(server.url + target, { method: 'POST', headers: { ...headers, authorization: `Bearer ${admin.bearer}`, [REQUEST_PROOF_HEADER]: proof }, body });
    await response.arrayBuffer();
    return response.status;
}

/** The ids of the person tags a write's passages hold, in their order, each once. */
async function idsOf(w: SealedWorld, memoryId: string): Promise<string[]> {
    const rows = await w.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.family_tier3_dictionaries f
        ON f.project_id = p.project_id AND f.ns = p.tier3_ns WHERE f.memory_id = ${memoryId} ORDER BY p.ordinal`;
    return [...new Set(rows.flatMap((r) => [...r.text.matchAll(/\[PERSON_([0-9a-f]{16})\]/gu)].map((m) => m[1]!)))];
}

/** A page's job by its write: its state and outcome. */
async function pageOf(w: SealedWorld, memoryId: string) {
    const [row] = await w.h.scratch.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE memory_id = ${memoryId} AND kind = 'page'`;
    return { state: row?.state, outcome: row?.outcome };
}

// @lesson -- red with the page's coreference reading no veto (services/masker/src/pipeline/mask.ts, the coreference's join): the
// carpenter's mention written under her identity after the administrator vetoed it.
test('@lesson a veto published holds against the page\'s coreference in a new write: the surname keeps the identity vetoed against the full name, which it took before the veto', { timeout: 120_000 }, async (t) => {
    const { w, session, worker, alice, merton } = await world(t);
    const before = await w.ingest(session, MET);
    assert.equal(before.status, 202);
    await worker.settled();
    assert.deepEqual(await idsOf(w, before.memoryId), [alice], 'the control: before the veto, one identity on the page');
    assert.equal(await veto(t, w, alice, merton), 200);
    await worker.settled();
    const after = await w.ingest(session, MET);
    assert.equal(after.status, 202);
    await worker.settled();
    assert.deepEqual(await idsOf(w, after.memoryId), [alice, merton], 'after it, the carpenter his own');
});

// @lesson -- red with a question's masking handed no vetoes (services/core/src/http/sealedRead.ts): the question's surname under her tag.
test('@lesson a question after a veto keeps the surname its own identity: its masked question holds the two tags', { timeout: 120_000 }, async (t) => {
    const { w, session, alice, merton } = await world(t);
    assert.equal(await veto(t, w, alice, merton), 200);
    let asked: QuestionMaskAnswer | null = null;
    w.hooks.onQuestion = (_request, answer) => { asked = answer; };
    const replyKey = await generateReplyKey();
    const envelope = await w.seal(session.bearer, { question: 'Did Alice Merton pay Merton?', spaces: [SPACE] }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    assert.equal((await w.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null })).status, 200);
    const masked = (asked as QuestionMaskAnswer | null)?.masked ?? '';
    assert.deepEqual([...masked.matchAll(/\[PERSON_([0-9a-f]{16})\]/gu)].map((m) => m[1]), [alice, merton], masked.replace(/[A-Za-z]{3,}/gu, 'w'));
});

// @lesson -- red with a veto's operation holding the mark FOR SHARE, or a first stage taking what a veto since names
// (services/core/src/repositories/documentStages.ts, vetoedSince): the page masked before the veto written under her identity.
test('@lesson a write whose masking a veto\'s publication comes between is refused at its first stage, masked_before_a_veto; sent again, it keeps the surname its own', { timeout: 120_000 }, async (t) => {
    const { w, session, worker, alice, merton } = await world(t);
    let published = 0;
    // Between the route's two statements, once the masker has answered: the veto published while the page is on its way.
    w.hooks.afterMask = async () => {
        if (published === 0) published = await veto(t, w, alice, merton);
    };
    const crossed = await w.ingest(session, MET);
    assert.equal(crossed.status, 202);
    delete w.hooks.afterMask;
    await worker.settled();
    assert.equal(published, 200, 'the control: the veto published during the write');
    assert.deepEqual(await pageOf(w, crossed.memoryId), { state: 'refused', outcome: { reason: 'masked_before_a_veto' } });
    assert.deepEqual(await idsOf(w, crossed.memoryId), [], 'nothing of it written');
    const again = await w.ingest(session, MET);
    await worker.settled();
    assert.deepEqual(await idsOf(w, again.memoryId), [alice, merton]);
});

// @lesson -- red with a veto carried as its pair alone, not its two classes' (services/core/src/repositories/sealedIngestFacts.ts,
// carriedParts, the vetoes): the carpenter written under the identity of a full name the administrator linked to the one vetoed.
test('@lesson a veto holds between classes: beside a full name an administrator linked to the identity vetoed, the surname keeps its own', { timeout: 120_000 }, async (t) => {
    const { w, session, worker, alice, merton } = await world(t);
    assert.equal((await w.ingest(session, 'Alice J. Merton signed the lease.')).status, 202);
    await worker.settled();
    const aliceJ = w.identityOfName('PERSON', 'Alice J. Merton');
    assert.equal(await veto(t, w, alice, aliceJ, 'links'), 200, 'the two writings of her linked by the administrator');
    assert.equal(await veto(t, w, alice, merton), 200);
    await worker.settled();
    const after = await w.ingest(session, 'Alice J. Merton met Merton, the carpenter, who is another person.');
    assert.equal(after.status, 202);
    await worker.settled();
    assert.deepEqual(await idsOf(w, after.memoryId), [aliceJ, merton], 'the carpenter his own, beside her other writing');
});
