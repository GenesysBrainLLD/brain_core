// The routes of a person's erasure through the whole binding over a live Postgres (erasureRoutes.ts): what each caller is answered and
// what is written for a proposal, a confirmation and an erasure's state; the proposal's reply opened by the client that holds its reply
// key, her candidates each with the masked passage it stands in, and by no other; the confirmation's 202, its Location, its record and its
// audit line, asked again with its key, with another body, and met in flight; each refusal of its own; an erasure's state as its record
// moves, and the project's erasures listed by theirs; and what each operation costs, its statements on the server's log and its round trips on the relay; the identities the step read
// beside her class and did not link, which the masker's double names. What a proposal reads and a confirmation writes is the repository's
// (repositories/personErasures.test.ts). Every id is invented; needs a server.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { generateReplyKey, openReply, type KeyHeld } from '../../../../packages/client/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { CONFIRMED_MOST, ErasureAccepted, ErasurePage, ErasureProposal, ErasureRecipients, ErasureState } from '../../../../packages/surface/src/schemas/erasures.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { ERASURE_STEPS, stepsBefore } from '../repositories/erasureInventory.ts';
import { writeClasses } from '../repositories/identityClasses.ts';
import { apiKeyWorld, newClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';
import { askedOnce, sessionProof } from '../repositories/testing/classesWorld.ts';
import type { ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { claimed, embedder, firstPorts, receive, stageJob, stageWorld } from '../repositories/testing/stageWorld.ts';
import { idempotencyKeyDigest, operationFingerprint } from './administrationOperation.ts';
import { maskerWith, refusal, rows, startHarness, type Harness, type ProofChoice, type Reply } from './testing/harness.ts';
import type { IdentityUnlinkedRequest } from '../../../../packages/masker-wire/src/index.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
/** The suite's database on the product's client, which the stages and the classes' writer take their transactions on. */
let product: ScratchDatabase;
const OTHER = projectIdOf('era-other');
const OTHER_OWNER = 'owner-erasure-other';
// H hers, on the page beside M, an e-mail; H2 hers, linked to her and on no page; W a writing of the page's URL standing for her; A
// another person of the project; ELSEWHERE another project's.
const [H, H2, M, W, A, ELSEWHERE] = ['0c0c0c0c0c0c0c0c', '0c1c1c1c1c1c1c1c', '0e0e0e0e0e0e0e0e', '0d0d0d0d0d0d0d0d', '0a0a0a0a0a0a0a0a', '0f0f0f0f0f0f0f0f'];
const PAGE = `TEST [PERSON_${H}] wrote from [EMAIL_${M}].`;
const WAITS = { timeout: 60_000 };

/** What the masker's double was asked of the identities unlinked beside her class, and what it answers. */
const unlinkedAsked: IdentityUnlinkedRequest[] = [];
let unlinkedAnswer: readonly string[] = [];

before(async () => {
    h = await startHarness({ relay: {}, masker: maskerWith({ identityUnlinked: async (request) => {
        unlinkedAsked.push(request);
        return { unlinked: [...unlinkedAnswer] };
    } }) });
    keys = apiKeyWorld(h.scratch);
    product = { ...h.scratch, db: h.database.db };
    await rows(h).project(OTHER, OTHER_OWNER);
    await persons(OTHER, [ELSEWHERE]);
});
after(async () => { await h?.close(); });

/** Persons of a project, each identity as the registry holds one. */
async function persons(projectId: string, ids: readonly string[]): Promise<void> {
    for (const id of ids) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
}

let worlds = 0;

/**
 * A project of the stages' world, its owner and a member of its Space, an administrator by a grant and a stranger; her page stored, its
 * first stage committed; H2 linked to her and published as generation 1; W written in the page's URL for her; A another person.
 */
async function erasureWorld() {
    const w = await stageWorld(product);
    const n = ++worlds;
    const names = { admin: `admin-era${n}`, stranger: `stranger-era${n}` };
    await keys.admin(w.projectId, names.admin, w.owner);
    await rows(h).user(names.stranger);
    const page = await receive(product, w, { content: PAGE });
    const [first] = await claimed(product, [stageJob(page, 1)]);
    assert.equal((await runStageOne(firstPorts(w, product.db, embedder()), first!)).kind, 'committed');
    const [passage] = await h.scratch.sql<Array<{ documentId: string; ordinal: number; text: string; ns: string }>>`
        SELECT document_id AS "documentId", ordinal, text, tier3_ns AS ns FROM core.passages WHERE project_id = ${w.projectId}`;
    await persons(w.projectId, [H2, W, A]);
    await h.scratch.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${passage!.ns}, ${W}, ${H})`;
    const at = h.clock.now();
    await writeClasses(product.db, CLASSES, await sessionProof(product, w.owner, 'admin', at), w.projectId, { kind: 'link', pair: [H, H2], type: null }, askedOnce(), at + 2_000);
    return { ...w, ...names, passage: { documentId: passage!.documentId, ordinal: passage!.ordinal, text: passage!.text } };
}
type World = Awaited<ReturnType<typeof erasureWorld>>;

const OPERATIONS = ['proposeErasure', 'confirmErasure', 'listErasures', 'getErasure', 'getErasureRecipients'] as const;
type OperationId = typeof OPERATIONS[number];

const admin = async (subject: string) => (await h.signIn(subject, { use: 'admin' })).bearer;
const codeOf = (reply: Reply) => (reply.body as { code?: string } | null)?.code ?? null;
const answerOf = (reply: Reply) => [reply.status, codeOf(reply)];
const auth = (bearer: string | null, extra: Record<string, string> = {}): Record<string, string> => ({ ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }), ...extra });
const proofOf = (proof: ProofChoice | undefined) => (proof === undefined ? {} : { proof });

/** A proposal of `identity`'s erasure by the bearer given, none where it is null, its reply key a new one unless given. */
async function propose(projectId: string, bearer: string | null, identity: string = H, options: { readonly replyKey?: unknown; readonly proof?: ProofChoice } = {}): Promise<Reply> {
    const replyKey = options.replyKey === undefined ? (await generateReplyKey()).publicJwk : options.replyKey;
    return h.request('POST', `/v1/projects/${projectId}/erasure-proposals`, { headers: auth(bearer), body: { identity, replyKey }, ...proofOf(options.proof) });
}

/** The plaintext of a proposal's reply, opened by the client that holds `replyKey` for the request of `proof`; or the code that refused it. */
async function openedWith(reply: Reply, replyKey: KeyHeld, proof: string): Promise<unknown> {
    const read = await openReply(JSON.stringify(reply.body), { replyKey, operationId: 'proposeErasure', proof });
    return read.ok ? JSON.parse(new TextDecoder().decode(read.plaintext)) as unknown : read.code;
}

/** A proposal of `identity`'s erasure by `bearer`, signed here: its reply, its proof, and the reply opened with the key it was asked with. */
async function proposed(projectId: string, bearer: string, identity: string = H) {
    const path = `/v1/projects/${projectId}/erasure-proposals`;
    const replyKey = await generateReplyKey();
    const body = { identity, replyKey: replyKey.publicJwk };
    const proof = await h.proofFor(bearer, 'POST', path, { body: JSON.stringify(body) });
    const reply = await h.request('POST', path, { headers: auth(bearer, { 'gb-request-proof': proof }), body });
    return { reply, proof, opened: reply.status === 200 ? await openedWith(reply, replyKey, proof) : null };
}

/** What a confirmation asks of the world's: her, H2 and M at generation 1. */
const CONFIRMED = { identity: H, generation: 1, identities: [M, H, H2] };

/** A confirmation of `body` by the bearer given, under the operation's key `key`, a new one unless given. */
function confirm(projectId: string, bearer: string | null, body: unknown = CONFIRMED, options: { readonly key?: string; readonly proof?: ProofChoice } = {}): Promise<Reply> {
    return h.request('POST', `/v1/projects/${projectId}/erasures`, { headers: auth(bearer, { 'idempotency-key': options.key ?? randomUUID() }), body, ...proofOf(options.proof) });
}

/** An erasure's state, read by the bearer given. */
const state = (projectId: string, bearer: string | null, erasureId: string, proof?: ProofChoice): Promise<Reply> =>
    h.request('GET', `/v1/projects/${projectId}/erasures/${erasureId}`, { headers: auth(bearer), ...proofOf(proof) });

/** A page of the project's erasures, read by the bearer given: `query` as its address writes it. */
const list = (projectId: string, bearer: string | null, query = '', proof?: ProofChoice): Promise<Reply> =>
    h.request('GET', `/v1/projects/${projectId}/erasures${query}`, { headers: auth(bearer), ...proofOf(proof) });

/** An erasure's recipients, read by the bearer given. */
const recipients = (projectId: string, bearer: string | null, erasureId: string, proof?: ProofChoice): Promise<Reply> =>
    h.request('GET', `/v1/projects/${projectId}/erasures/${erasureId}/recipients`, { headers: auth(bearer), ...proofOf(proof) });

/** What an operation of this suite could have written: the project's erasures' records, and their audit lines. */
async function written(projectId: string) {
    const [row] = await h.scratch.sql`SELECT
        (SELECT json_agg(json_build_array(erasure_id, identity, identities, generation, step, confirmed_by) ORDER BY erasure_id) FROM core.person_erasures
            WHERE project_id = ${projectId}) AS records,
        (SELECT json_agg(json_build_array(actor_kind, actor_id, action, target_doc_path) ORDER BY target_doc_path) FROM core.audit_logs
            WHERE project_id = ${projectId} AND target_collection = 'person_erasures') AS audit`;
    return row as { records: unknown[][] | null; audit: string[][] | null };
}

/** The callers every operation refuses, each by what it presents, and the answer: in the order a route refuses in. */
const REFUSED: ReadonlyArray<readonly [string, (w: World, key: WrittenKey) => Promise<{ readonly bearer: string | null; readonly proof?: ProofChoice }>, readonly [number, string], (string | undefined)?]> = [
    ['no bearer', async () => ({ bearer: null }), [401, 'unauthorized'], 'no_bearer'],
    ['an edge credential', async () => ({ bearer: `gbe_${'A'.repeat(43)}` }), [401, 'unbound_credential_edge_only']],
    ['an API key of the project, held by its administrator', async (_w, key) => ({ bearer: key.bearer, proof: { key: key.client.privateJwk } }), [401, 'unauthorized'], 'malformed_bearer'],
    ['the owner\'s session with no proof', async (w) => ({ bearer: await admin(w.owner), proof: false }), [401, 'client_proof_missing']],
    ['the owner\'s session with another key\'s proof', async (w) => ({ bearer: await admin(w.owner), proof: { key: newClientKey().privateJwk } }), [401, 'unauthorized'], 'client_proof_invalid'],
    ['a member of a Space', async (w) => ({ bearer: await admin(w.member) }), [403, 'operation_not_permitted']],
    ['a stranger', async (w) => ({ bearer: await admin(w.stranger) }), [403, 'not_a_member']],
    ['another project\'s owner', async () => ({ bearer: await admin(OTHER_OWNER) }), [403, 'not_a_member']],
];

test('each operation by a caller that may not -- no credential, the edge\'s, a key, no proof, another key\'s, a member, a stranger, another project\'s owner -- and a confirmation with a data plane\'s session: its own answer, and nothing written', WAITS, async () => {
    const w = await erasureWorld();
    const { erasureId } = (await confirm(w.projectId, await admin(w.owner))).body as { erasureId: string };
    const key = await keys.key({ projectId: w.projectId, appId: await keys.app(w.projectId), heldBy: w.admin, spaceIds: [w.clusterId], createdAt: new Date(h.clock.now() - 1_000) });
    const ask: Record<OperationId, (presented: { readonly bearer: string | null; readonly proof?: ProofChoice }) => Promise<Reply>> = {
        proposeErasure: (p) => propose(w.projectId, p.bearer, H, { ...proofOf(p.proof) }),
        confirmErasure: (p) => confirm(w.projectId, p.bearer, CONFIRMED, { ...proofOf(p.proof) }),
        listErasures: (p) => list(w.projectId, p.bearer, `?cursor=${erasureId}`, p.proof),
        getErasure: (p) => state(w.projectId, p.bearer, erasureId, p.proof),
        getErasureRecipients: (p) => recipients(w.projectId, p.bearer, erasureId, p.proof),
    };
    for (const [who, present, answer, reason] of REFUSED) {
        const presented = await present(w, key);
        const before = await written(w.projectId);
        for (const operation of OPERATIONS) {
            const reply = await ask[operation](presented);
            assert.deepEqual([answerOf(reply), reply.body], [[...answer], refusal(answer[1] as 'unauthorized')], `${operation} by ${who}`);
            if (reason !== undefined) assert.deepEqual(h.answered.at(-1)?.outcome, { reason }, `${operation} by ${who}: the reason, the outcome's`);
        }
        assert.deepEqual(await written(w.projectId), before, `${who}: nothing written`);
    }
    // An administrator's data plane's session proposes and reads an erasure's state as the administrator's session does; it confirms nothing.
    for (const subject of [w.owner, w.admin]) {
        const data = await h.bearerFor(subject);
        const before = await written(w.projectId);
        assert.deepEqual([answerOf(await confirm(w.projectId, data)), (await propose(w.projectId, data)).status, (await state(w.projectId, data, erasureId)).status, (await list(w.projectId, data)).status],
            [[403, 'admin_session_required'], 200, 200, 200], subject);
        assert.deepEqual(await written(w.projectId), before, `${subject}'s data plane's session: nothing written`);
    }
});

test('a proposal by the owner and by an administrator, opened by the client that holds its reply key: her candidates at the generation, each with the masked passage it stands in, none where no passage holds it; by another key, nothing', WAITS, async () => {
    const w = await erasureWorld();
    const candidates = [
        { identity: H, type: 'PERSON', relation: 'class', passage: w.passage },
        { identity: H2, type: 'PERSON', relation: 'class', passage: null },
        { identity: M, type: 'EMAIL', relation: 'seen', passage: w.passage },
        { identity: W, type: 'PERSON', relation: 'url', passage: null },
    ];
    for (const by of ['owner', 'admin'] as const) {
        const { reply, proof, opened } = await proposed(w.projectId, await admin(w[by]));
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.deepEqual([Object.keys(reply.body as object), reply.headers.get('cache-control')], [['reply'], 'no-store']);
        assert.deepEqual(opened, { generation: 1, identity: H, candidates, truncated: false }, `the proposal by the ${by}`);
        assert.ok(ErasureProposal.safeParse(opened).success, 'the declared plaintext');
        assert.deepEqual(h.answered.at(-1)?.outcome, { rows: 4 }, 'the candidates counted, none named');
        assert.equal(await openedWith(reply, await generateReplyKey(), proof), 'reply_not_for_request', 'another key opens nothing');
    }
    // Asked of her other identity, the same candidates: her class is one.
    assert.deepEqual((await proposed(w.projectId, await admin(w.owner), H2)).opened, { generation: 1, identity: H2, candidates, truncated: false });
});

test('a confirmation by the owner and by an administrator: 202, its Location, its record and an audit line naming the record alone; asked again with its key, its ids in another order, the same erasure, repeated; another body under the key, 422; nothing written twice', WAITS, async () => {
    const w = await erasureWorld();
    const key = randomUUID();
    let first = '';
    for (const by of ['owner', 'admin'] as const) {
        const bearer = await admin(w[by]);
        const confirmedAt = new Date(h.clock.now()).toISOString();
        const created = await confirm(w.projectId, bearer, CONFIRMED, { key });
        assert.equal(created.status, 202, JSON.stringify(created.body));
        const { erasureId } = created.body as { erasureId: string };
        if (by === 'owner') first = erasureId;
        else assert.notEqual(erasureId, first, 'the same key in another administrator\'s hands names another operation');
        const location = `/v1/projects/${w.projectId}/erasures/${erasureId}`;
        assert.match(erasureId, /^era_[a-f0-9]{32}$/);
        assert.deepEqual([created.body, created.headers.get('location')], [{ status: 'Accepted', erasureId, state: 'confirmed', repeated: false }, location]);
        assert.ok(ErasureAccepted.safeParse(created.body).success, 'the declared answer');
        const [record] = await h.scratch.sql`SELECT identity, identities, generation::int4 AS generation, step, confirmed_by FROM core.person_erasures WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
        assert.deepEqual({ ...record }, { identity: H, identities: [H, H2, M], generation: 1, step: 0, confirmed_by: w[by] }, 'the ids confirmed, ascending');
        const audit = (await written(w.projectId)).audit?.filter((line) => line[3] === `person_erasures:${erasureId}`);
        assert.deepEqual(audit, [['subject', w[by], 'person_erasure_confirmed', `person_erasures:${erasureId}`]], 'one audit line, which names the record alone');
        const done = await written(w.projectId);
        const again = await confirm(w.projectId, bearer, { ...CONFIRMED, identities: [H2, M, H] }, { key });
        assert.deepEqual([again.status, again.body, again.headers.get('location')], [202, { status: 'Accepted', erasureId, state: 'confirmed', repeated: true }, location]);
        assert.deepEqual(h.answered.at(-1)?.outcome, { repeated: true });
        const another = await confirm(w.projectId, bearer, { ...CONFIRMED, identities: [H, H2] }, { key });
        assert.deepEqual([answerOf(another), another.body], [[422, 'idempotency_key_reused'], refusal('idempotency_key_reused')]);
        assert.deepEqual(await written(w.projectId), done, 'nothing written twice');
        const read = await h.request('GET', location, { headers: auth(bearer) });
        assert.deepEqual([read.status, read.body], [200, {
            erasureId, generation: 1, state: 'confirmed', steps: ERASURE_STEPS.map((name) => ({ name, done: false })), attempts: 0, lastFailure: null, confirmedAt,
            finishedAt: null, outcome: null,
        }], 'the state Location names');
    }
    // The operation's key answers before any refusal of the request: another body its proposal would refuse, 422; the same body once her
    // identity is gone, as her erasure's steps leave her, the erasure of the first time.
    const owner = await admin(w.owner);
    assert.deepEqual(answerOf(await confirm(w.projectId, owner, { ...CONFIRMED, identities: [H, A] }, { key })), [422, 'idempotency_key_reused']);
    await h.scratch.sql`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${H}`;
    assert.deepEqual(answerOf(await confirm(w.projectId, owner)), [404, 'identity_not_found'], 'the control: under a new key, her identity gone');
    const after = await confirm(w.projectId, owner, CONFIRMED, { key });
    assert.deepEqual([after.status, after.body], [202, { status: 'Accepted', erasureId: first, state: 'confirmed', repeated: true }], 'her identity gone');
});

test('an identity the project does not hold is 404 identity_not_found, a generation it keeps no more 409 generation_not_kept, an id the proposal at the generation does not hold 409 not_proposed, an erasure of another project or of none 404 erasure_not_found; nothing written', WAITS, async () => {
    const w = await erasureWorld();
    const bearer = await admin(w.owner);
    const { erasureId: elsewhere } = (await confirm(OTHER, await admin(OTHER_OWNER), { identity: ELSEWHERE, generation: 0, identities: [ELSEWHERE] })).body as { erasureId: string };
    const before = await written(w.projectId);
    for (const [what, asked, answer] of [
        ['another project\'s identity proposed', () => propose(w.projectId, bearer, ELSEWHERE), [404, 'identity_not_found']],
        ['an identity of none proposed', () => propose(w.projectId, bearer, 'ffffffffffffffff'), [404, 'identity_not_found']],
        ['another project\'s identity confirmed', () => confirm(w.projectId, bearer, { identity: ELSEWHERE, generation: 1, identities: [ELSEWHERE] }), [404, 'identity_not_found']],
        ['a generation the project never published', () => confirm(w.projectId, bearer, { ...CONFIRMED, generation: 9 }), [409, 'generation_not_kept']],
        ['another person of the project', () => confirm(w.projectId, bearer, { ...CONFIRMED, identities: [H, A] }), [409, 'not_proposed']],
        ['generation 0 once a generation is published', () => confirm(w.projectId, bearer, { ...CONFIRMED, generation: 0, identities: [H] }), [409, 'generation_not_kept']],
        ['another project\'s erasure', () => state(w.projectId, bearer, elsewhere), [404, 'erasure_not_found']],
        ['an erasure of none', () => state(w.projectId, bearer, `era_${'0'.repeat(32)}`), [404, 'erasure_not_found']],
    ] as const) {
        const reply = await asked();
        assert.deepEqual([answerOf(reply), reply.body], [[...answer], refusal(answer[1])], what);
    }
    assert.deepEqual(await written(w.projectId), before, 'nothing written');
    assert.equal((await state(OTHER, await admin(OTHER_OWNER), elsewhere)).status, 200, 'the control: its own project reads it');
});

/** An erasure's record as a confirmation wrote it: what it names of her, and the step it starts at. */
const recordOf = async (projectId: string, erasureId: string) => {
    const [record] = await h.scratch.sql`SELECT identity, identities, account, generation::int4 AS generation, step FROM core.person_erasures WHERE project_id = ${projectId} AND erasure_id = ${erasureId}`;
    return { ...record };
};

// @lesson -- an administrator confirms her account, alone or with her identities; red with the account kept off the record (personErasures.ts, written): an erasure
// by her account that took nothing she wrote; red with the account taken as it came (accountKnown): an administrator's slip answered as an erasure.
test('a confirmation of her account, alone or beside her identities: 202, its record and its state, her identities\' steps done where it names none; asked again with its key the same, another account under the key 422; an account of no person of the project 404 account_not_found, nothing written', WAITS, async (t) => {
    const w = await erasureWorld();
    const bearer = await admin(w.admin);
    const key = randomUUID();
    const { reply: alone, cost } = await counted(t, 'her account confirmed', () => confirm(w.projectId, bearer, { account: w.writer }, { key }));
    assert.deepEqual([alone.status, cost], [202, '1 and 2'], JSON.stringify(alone.body));
    const { erasureId } = alone.body as { erasureId: string };
    assert.deepEqual(await recordOf(w.projectId, erasureId), { identity: null, identities: null, account: w.writer, generation: 1, step: stepsBefore('account') });
    const read = (await state(w.projectId, bearer, erasureId)).body as { state: string; steps: Array<{ name: string; done: boolean }> };
    assert.deepEqual([read.state, read.steps.filter((step) => !step.done).map((step) => step.name)], ['confirmed', ['account', 'lexicons', 'forget', 'record']], 'the steps of her identities have nothing to do');
    assert.ok(ErasureState.safeParse(read).success && !JSON.stringify(read).includes(w.writer), 'the declared state, which never names her');
    const again = await confirm(w.projectId, bearer, { account: w.writer }, { key });
    assert.deepEqual([again.status, (again.body as { erasureId: string; repeated: boolean }).erasureId, (again.body as { repeated: boolean }).repeated], [202, erasureId, true]);
    for (const body of [{ account: w.member }, { ...CONFIRMED, account: w.writer }, CONFIRMED]) assert.deepEqual(answerOf(await confirm(w.projectId, bearer, body, { key })), [422, 'idempotency_key_reused']);
    const both = await confirm(w.projectId, bearer, { ...CONFIRMED, account: w.writer });
    assert.deepEqual(await recordOf(w.projectId, (both.body as { erasureId: string }).erasureId), { identity: H, identities: [H, H2, M], account: w.writer, generation: 1, step: 0 });
    // Who the project knows: its owner and whoever administers it, a member, one removed since; none of another project, no app's end user, no identity of hers.
    await h.scratch.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${w.member}`;
    for (const account of [w.owner, w.admin, w.member]) assert.equal((await confirm(w.projectId, bearer, { account })).status, 202, account);
    const before = await written(w.projectId);
    for (const account of [w.stranger, OTHER_OWNER, H, `${w.writer} `]) {
        const refused = await confirm(w.projectId, bearer, { account });
        assert.deepEqual([answerOf(refused), refused.body], [[404, 'account_not_found'], refusal('account_not_found')], account);
    }
    assert.deepEqual(answerOf(await confirm(w.projectId, bearer, { ...CONFIRMED, account: w.stranger })), [404, 'account_not_found'], 'beside her identities too: nothing half confirmed');
    assert.deepEqual(answerOf(await confirm(w.projectId, bearer, { ...CONFIRMED, identities: [H, A], account: w.writer })), [409, 'not_proposed']);
    // One whose only membership went with its Space is known by what she wrote.
    await h.scratch.sql`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order) VALUES (${w.projectId}, ${w.clusterId}, ${'9'.repeat(32)}, 'subject', ${w.stranger}, 'memory', 1)`;
    assert.deepEqual(await written(w.projectId), before, 'nothing written by any refusal');
    assert.equal((await confirm(w.projectId, bearer, { account: w.stranger })).status, 202);
    // And one whose only row is a tombstone of a document she wrote, under the owner the core derives of her.
    // @lesson -- red with her account's writer named by her subject (personErasures.ts, accountKnown, writerOf): 404, her tombstone never taken.
    const gone = 'TEST-a-writer-of-tombstones-alone';
    await h.scratch.sql`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, version, stage, change, changes, source, speaker, version_at)
        VALUES (${w.projectId}, ${w.clusterId}, ${`doc_${'6d'.repeat(16)}`}, 'subject', ${TEST_CHANGE_OWNERS({ kind: 'subject', id: gone })}, 1, 3, 'deleted', 4, 'document', 'person', now())`;
    assert.equal((await confirm(w.projectId, bearer, { account: gone })).status, 202, 'known by her tombstone');
});

/** A text of JSON with each character of `text` written as six, as a client may write any. */
const escaped = (text: string): string => [...text].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');

test('a body of no proposal\'s or confirmation\'s form is 400 before any statement; the largest a confirmation takes, 257 ids and an account each character written as six, reaches its statement', WAITS, async () => {
    const w = await erasureWorld();
    const bearer = await admin(w.owner);
    const replyKey = (await generateReplyKey()).publicJwk;
    const ids = (count: number) => [H, ...Array.from({ length: count - 1 }, (_, i) => (0x1000 + i).toString(16).padStart(16, '0'))];
    for (const [what, asked, reason] of [
        ['an identity of no id\'s form', () => propose(w.projectId, bearer, 'A'.repeat(16)), 'invalid_body'],
        ['a member no proposal names', () => h.request('POST', `/v1/projects/${w.projectId}/erasure-proposals`, { headers: auth(bearer), body: { identity: H, replyKey, note: 'TEST' } }), 'invalid_body'],
        ['no reply key', () => h.request('POST', `/v1/projects/${w.projectId}/erasure-proposals`, { headers: auth(bearer), body: { identity: H } }), 'invalid_body'],
        ['an id twice', () => confirm(w.projectId, bearer, { ...CONFIRMED, identities: [H, H2, H] }), 'invalid_body'],
        ['the identity proposed of not among the ids', () => confirm(w.projectId, bearer, { ...CONFIRMED, identities: [H2, M] }), 'invalid_body'],
        ['no id', () => confirm(w.projectId, bearer, { ...CONFIRMED, identities: [] }), 'invalid_body'],
        [`${CONFIRMED_MOST + 1} ids`, () => confirm(w.projectId, bearer, { ...CONFIRMED, identities: ids(CONFIRMED_MOST + 1) }), 'invalid_body'],
        ['a generation below 0', () => confirm(w.projectId, bearer, { ...CONFIRMED, generation: -1 }), 'invalid_body'],
        ['a generation of no integer', () => confirm(w.projectId, bearer, { ...CONFIRMED, generation: 1.5 }), 'invalid_body'],
        ['a member no confirmation names', () => confirm(w.projectId, bearer, { ...CONFIRMED, note: 'TEST' }), 'invalid_body'],
        ['nothing to erase by', () => confirm(w.projectId, bearer, {}), 'invalid_body'],
        ['an identity with no generation and no ids', () => confirm(w.projectId, bearer, { identity: H }), 'invalid_body'],
        ['an account beside an identity with no ids', () => confirm(w.projectId, bearer, { identity: H, generation: 1, account: w.writer }), 'invalid_body'],
        ['an account blank by the port\'s rule', () => confirm(w.projectId, bearer, { account: ' \t' }), 'invalid_body'],
        ['an account past a subject\'s bytes', () => confirm(w.projectId, bearer, { account: '\u00e9'.repeat(1_025) }), 'invalid_body'],
    ] as const) {
        h.log.clear();
        const reply = await asked();
        assert.deepEqual([answerOf(reply), h.answered.at(-1)?.outcome, h.log.statements()], [[400, 'invalid_request'], { refusal: reason }, []], what);
    }
    h.log.clear();
    const wrongKey = await propose(w.projectId, bearer, H, { replyKey: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'A'.repeat(43) } });
    assert.deepEqual([answerOf(wrongKey), h.log.statements()], [[400, 'reply_key_invalid'], []], 'a reply key of no point of the curve');
    const most = ids(CONFIRMED_MOST);
    const raw = `{"${escaped('identity')}":"${escaped(H)}","${escaped('generation')}":1,"${escaped('identities')}":[${most.map((id) => `"${escaped(id)}"`).join(',')}],"${escaped('account')}":"${escaped('a'.repeat(2_048))}"}`;
    const largest = await h.request('POST', `/v1/projects/${w.projectId}/erasures`, { headers: auth(bearer, { 'idempotency-key': randomUUID(), 'content-type': 'application/json' }), rawBody: raw });
    assert.deepEqual(answerOf(largest), [409, 'not_proposed'], `${Buffer.byteLength(raw)} bytes, its ids read and compared with the proposal's`);
});

test('an erasure\'s state as its record moves: confirmed at step 0; erasing from its first attempt, the steps its record passed done, its last failure; erased once ended, its outcome, never her identities', WAITS, async () => {
    const w = await erasureWorld();
    const bearer = await admin(w.owner);
    const confirmedAt = new Date(h.clock.now()).toISOString();
    const key = randomUUID();
    const { erasureId } = (await confirm(w.projectId, bearer, CONFIRMED, { key })).body as { erasureId: string };
    const read = async () => {
        const reply = await state(w.projectId, bearer, erasureId);
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.ok(ErasureState.safeParse(reply.body).success, 'the declared answer');
        return reply.body as Record<string, unknown>;
    };
    const steps = (done: number) => ERASURE_STEPS.map((name, i) => ({ name, done: i < done }));
    const confirmed = { erasureId, generation: 1, state: 'confirmed', steps: steps(0), attempts: 0, lastFailure: null, confirmedAt, finishedAt: null, outcome: null };
    assert.deepEqual(await read(), confirmed);
    await h.scratch.sql`UPDATE core.person_erasures SET attempts = 1, last_failure = 'masker_unavailable' WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    assert.deepEqual(await read(), { ...confirmed, state: 'erasing', attempts: 1, lastFailure: 'masker_unavailable' }, 'an attempt taken, no step done');
    await h.scratch.sql`UPDATE core.person_erasures SET step = 3, attempts = 2, last_failure = NULL WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    assert.deepEqual(await read(), { ...confirmed, state: 'erasing', steps: steps(3), attempts: 2 }, 'three steps done, the last attempt a success');
    const finishedAt = new Date(h.clock.now() + 60_000);
    await h.scratch.sql`UPDATE core.person_erasures SET step = ${ERASURE_STEPS.length}, finished_at = ${finishedAt}, outcome = ${h.scratch.sql.json({ passages: 1 })}, identity = NULL,
        identities = NULL, request_fingerprint = NULL WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    const erased = await read();
    assert.deepEqual(erased, { ...confirmed, state: 'erased', steps: steps(ERASURE_STEPS.length), attempts: 2, finishedAt: finishedAt.toISOString(), outcome: { passages: 1 } });
    assert.ok(![H, H2, M].some((id) => JSON.stringify(erased).includes(id)), 'never her identities');
    // Asked again under its key once ended, its request's digest of her ids gone with them: no body is the first one any more.
    assert.deepEqual(answerOf(await confirm(w.projectId, bearer, CONFIRMED, { key })), [422, 'idempotency_key_reused']);
});

// @lesson -- red with a page parted from the next by its rows' states and not by their place (personErasures.ts, listPersonErasures, `start`): an
// erasure that ends between two pages, the page's last, starts the walk again or ends it, and one not finished is never listed. Red too with
// a member of the record beside the four, or with a state said otherwise than getErasure says it.
test('@lesson the project\'s erasures are listed the first confirmed first, two of one instant by their ids, each with its id, its state and its instants as getErasure says them and nothing else; by the states asked, a page at a time, past one that has ended since; another project\'s never', WAITS, async () => {
    const [w, other] = [await erasureWorld(), await erasureWorld()];
    const bearer = await admin(w.owner);
    const made: string[] = [];
    // The third and the fourth at one instant; the fifth by an account alone, a person's subject.
    for (const [body, ms] of [[CONFIRMED, 1_000], [CONFIRMED, 1_000], [CONFIRMED, 0], [CONFIRMED, 1_000], [{ account: w.member }, 0]] as const) {
        const reply = await confirm(w.projectId, bearer, body);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        made.push((reply.body as { erasureId: string }).erasureId);
        h.clock.advance(ms);
    }
    const foreign = (await confirm(other.projectId, await admin(other.owner))).body as { erasureId: string };
    const ended = (id: string) => h.scratch.sql`UPDATE core.person_erasures SET step = ${ERASURE_STEPS.length}, attempts = attempts + 1, finished_at = ${new Date(h.clock.now())},
        outcome = '{}', handles = NULL, identity = NULL, identities = NULL, request_fingerprint = NULL WHERE project_id = ${w.projectId} AND erasure_id = ${id}`;
    await ended(made[0]!);
    await h.scratch.sql`UPDATE core.person_erasures SET step = 1, attempts = 2, last_failure = 'handles_missing', handles = ${h.scratch.sql.json([PAGE])} WHERE project_id = ${w.projectId} AND erasure_id = ${made[1]!}`;
    const [erased, erasing, ...confirmed] = [made[0]!, made[1]!, ...[made[2]!, made[3]!].sort(), made[4]!];
    const page = async (query = '') => {
        const reply = await list(w.projectId, bearer, query);
        assert.equal(reply.status, 200, `${query}: ${JSON.stringify(reply.body)}`);
        assert.ok(ErasurePage.safeParse(reply.body).success, 'the declared answer');
        return reply.body as { readonly data: ReadonlyArray<{ readonly erasureId: string }>; readonly nextCursor: string | null };
    };
    const whole = await page();
    assert.deepEqual(h.answered.at(-1)?.outcome, { rows: 5 }, 'its line on the log says how many, no id');
    const said = await Promise.all([erased, erasing, ...confirmed].map(async (id) => {
        const { erasureId, state: is, confirmedAt, finishedAt } = (await state(w.projectId, bearer, id!)).body as Record<string, unknown>;
        return { erasureId, state: is, confirmedAt, finishedAt };
    }));
    assert.deepEqual([whole, said.map((one) => one.state)], [{ data: said, nextCursor: null }, ['erased', 'erasing', 'confirmed', 'confirmed', 'confirmed']]);
    assert.ok(![H, H2, M, w.member, w.owner, foreign.erasureId].some((of) => JSON.stringify(whole).includes(of)), 'whom each is of, who confirmed it, another project\'s');
    const ids = async (query: string) => (await page(query)).data.map(({ erasureId }) => erasureId);
    for (const [states, listed] of [
        ['erased', [erased]], ['erasing', [erasing]], ['confirmed', confirmed], ['confirmed,erasing', [erasing, ...confirmed]], ['erased,confirmed', [erased, ...confirmed]],
        ['erasing,erased,confirmed', [erased, erasing, ...confirmed]], ['erased,erased', [erased]],
    ] as const) assert.deepEqual(await ids(`?state=${states}`), listed, states);
    // A walk of those not finished, the first of them ended once its page was read: the next page starts after it all the same, the one after
    // it between the two of one instant, and the last, as full as a page may be, says it is the last.
    const first = await page('?state=confirmed,erasing&limit=1');
    assert.deepEqual([first.data.map(({ erasureId }) => erasureId), first.nextCursor], [[erasing], erasing]);
    await ended(erasing!);
    const second = await page(`?state=confirmed,erasing&limit=1&cursor=${first.nextCursor}`);
    const last = await page(`?state=confirmed,erasing&limit=2&cursor=${second.nextCursor}`);
    assert.deepEqual([second.data, last.data, last.nextCursor].map((part) => (Array.isArray(part) ? part.map((one: { erasureId: string }) => one.erasureId) : part)), [confirmed.slice(0, 1), confirmed.slice(1), null]);
    for (const cursor of ['TEST', `era_${'0'.repeat(32)}`, foreign.erasureId]) {
        const refused = await list(w.projectId, bearer, `?cursor=${cursor}`);
        assert.deepEqual([answerOf(refused), (refused.body as { issues: unknown[] }).issues], [[400, 'invalid_request'], [{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]], cursor);
    }
    for (const states of ['', 'finished', 'confirmed,', 'confirmed, erasing', 'ERASED', 'erased,erased,erased,erased']) {
        const refused = await list(w.projectId, bearer, `?state=${encodeURIComponent(states)}`);
        assert.deepEqual([answerOf(refused), (refused.body as { issues: unknown[] }).issues], [[400, 'invalid_request'], [{ in: 'query', name: 'state', code: 'malformed_parameter' }]], states);
    }
    assert.deepEqual((await list(other.projectId, await admin(other.owner), '?state=erasing')).body, { data: [], nextCursor: null }, 'none');
});

// @lesson -- red with the recipients read of no record, of another project's, or for a caller who administers nothing (erasureRoutes.ts,
// getErasureRecipients; personErasures.ts, readPersonErasure's `recipients`).
test('@lesson an erasure\'s recipients as its record keeps them: null until her identities\' step read them, then each destination by day, oldest first; an erasure of another project or of none 404 erasure_not_found', WAITS, async () => {
    const [w, other] = [await erasureWorld(), await erasureWorld()];
    const bearer = await admin(w.owner);
    const { erasureId } = (await confirm(w.projectId, bearer)).body as { erasureId: string };
    const read = async () => {
        const reply = await recipients(w.projectId, bearer, erasureId);
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.ok(ErasureRecipients.safeParse(reply.body).success, 'the declared answer');
        return reply.body;
    };
    assert.deepEqual(await read(), { erasureId, recipients: null }, 'none read yet');
    const list = [{ destination: 'eu-model', day: '2026-12-01', releases: 2 }, { destination: 'us-model', day: '2026-12-03', releases: 1 }];
    await h.scratch.sql`UPDATE core.person_erasures SET recipients = ${h.scratch.sql.json(list)} WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    assert.deepEqual(await read(), { erasureId, recipients: list });
    for (const [projectId, id] of [[other.projectId, erasureId], [w.projectId, `era_${'0'.repeat(32)}`]] as const) {
        const reply = await recipients(projectId, projectId === w.projectId ? bearer : await admin(other.owner), id);
        assert.deepEqual([reply.status, reply.body], [404, refusal('erasure_not_found')], `${projectId} ${id}`);
    }
});

/** A request's statements, as the server logged them, and its round trips on the relay, its connection warm. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ readonly reply: Reply; readonly cost: string }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().map((text) => text.trim().split(/\s+/).slice(0, 2).join(' ').toLowerCase());
    t.diagnostic(`${what}: ${statements.length} statements, ${roundTrips} round trips: ${JSON.stringify(statements)}`);
    return { reply, cost: `${statements.length} and ${roundTrips}` };
}

test('what each operation costs: a proposal 2 statements and 4 round trips, a confirmation 1 and 2 and asked again the same, the erasures listed, an erasure\'s state and its recipients 1 and 2 each; each refused at its caller 1 and 2', WAITS, async (t) => {
    const w = await erasureWorld();
    const bearer = await admin(w.owner);
    assert.deepEqual(((c) => [c.reply.status, c.cost])(await counted(t, 'a proposal', () => propose(w.projectId, bearer))), [200, '2 and 4']);
    const key = randomUUID();
    const first = await counted(t, 'a confirmation', () => confirm(w.projectId, bearer, CONFIRMED, { key }));
    assert.deepEqual([first.reply.status, first.cost], [202, '1 and 2']);
    const again = await counted(t, 'a confirmation asked again', () => confirm(w.projectId, bearer, CONFIRMED, { key }));
    assert.deepEqual([again.reply.status, again.cost], [202, '1 and 2']);
    const { erasureId } = first.reply.body as { erasureId: string };
    assert.deepEqual(((c) => [c.reply.status, c.cost])(await counted(t, 'the erasures not finished', () => list(w.projectId, bearer, '?state=confirmed,erasing'))), [200, '1 and 2']);
    assert.deepEqual(((c) => [c.reply.status, c.cost])(await counted(t, 'an erasure\'s state', () => state(w.projectId, bearer, erasureId))), [200, '1 and 2']);
    assert.deepEqual(((c) => [c.reply.status, c.cost])(await counted(t, 'an erasure\'s recipients', () => recipients(w.projectId, bearer, erasureId))), [200, '1 and 2']);
    const member = await admin(w.member);
    const data = await h.bearerFor(w.owner);
    for (const [what, send, answer] of [
        ['a proposal by a member', () => propose(w.projectId, member), [403, 'operation_not_permitted']],
        ['a confirmation with the data plane\'s session', () => confirm(w.projectId, data), [403, 'admin_session_required']],
        ['the erasures listed by a member', () => list(w.projectId, member), [403, 'operation_not_permitted']],
        ['an erasure\'s state read by a member', () => state(w.projectId, member, erasureId), [403, 'operation_not_permitted']],
    ] as const) {
        const { reply, cost } = await counted(t, what, send);
        assert.deepEqual([answerOf(reply), cost], [[...answer], '1 and 2'], what);
    }
});

type Candidate = { readonly identity: string; readonly type: string; readonly relation: string; readonly passage: unknown };

// @lesson -- red with the proposal asking the masker nothing, or a confirmation not asking it again of an id no statement proposed
// (erasureRoutes.ts, proposedOf, and the confirmation's second statement): A proposed by no relation, its confirmation 409 not_proposed.
test('@lesson an identity the step read beside her class and did not link is proposed, unlinked, under the registry\'s type; confirmed, the masker asked again at both generations; with no state kept, the masker asked nothing', WAITS, async () => {
    const w = await erasureWorld();
    const bearer = await admin(w.owner);
    unlinkedAsked.length = 0;
    unlinkedAnswer = [A];
    const before = await proposed(w.projectId, bearer);
    assert.deepEqual([unlinkedAsked.length, (before.opened as { candidates: Candidate[] }).candidates.filter((c) => c.relation === 'unlinked')], [0, []],
        'no state kept, no step read anything: the masker asked nothing');
    // The generation's state as a step seals it, which only the masker opens: bytes of no meaning here, the double's, of a sealed row's shape.
    const sealed = randomBytes(29 + 64);
    await h.scratch.sql`UPDATE core.identity_generations SET state = ${sealed} WHERE project_id = ${w.projectId}`;
    unlinkedAnswer = [A, H2];
    const { opened } = await proposed(w.projectId, bearer);
    assert.deepEqual(unlinkedAsked.map((r) => [r.workspace, r.identities, r.states]), [[w.projectId, [H, H2], [sealed.toString('base64url')]]], 'her class and the current state');
    assert.deepEqual((opened as { candidates: Candidate[] }).candidates.filter((c) => c.relation === 'unlinked'), [{ identity: A, type: 'PERSON', relation: 'unlinked', passage: null }],
        'A after the others, H2 hers already');
    unlinkedAsked.length = 0;
    unlinkedAnswer = [];
    assert.deepEqual(answerOf(await confirm(w.projectId, bearer, { identity: H, generation: 1, identities: [H, A] })), [409, 'not_proposed'], 'the masker names A no more');
    assert.deepEqual(unlinkedAsked.map((r) => r.states.length), [2], 'asked at the generation shown and at the current one');
    unlinkedAnswer = [A];
    const reply = await confirm(w.projectId, bearer, { identity: H, generation: 1, identities: [H, A] });
    assert.equal(reply.status, 202);
    assert.deepEqual((await written(w.projectId)).records?.map((record) => record[2]), [[A, H]], 'A confirmed, M and H2 not: never erased unconfirmed');
});

/** Resolves once a statement of this suite's database waits on a lock; bounded by the test (waits.ts, heldWaitsReach). */
const waitingOnLock = (t: TestContext): Promise<void> => heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, 'a statement on the suite\'s transaction');

test('a confirmation that met another of its operation in flight reads the operation again, its caller first: the same request is answered the erasure the other wrote, repeated, another 422; 2 statements and 4 round trips', WAITS, async (t) => {
    const w = await erasureWorld();
    const bearer = await admin(w.owner);
    for (const [what, theirs, answer] of [['the same request', [H, H2, M], 202], ['another request', [H], 422]] as const) {
        const key = randomUUID();
        const winner = `era_${randomBytes(16).toString('hex')}`;
        const held = await h.scratch.sql.reserve();
        try {
            // The other confirmation of the operation, written and not committed: the request's statement meets it at the operation's index.
            await held`BEGIN`;
            await held`INSERT INTO core.person_erasures (project_id, erasure_id, generation, identity, identities, confirmed_by, confirmed_at, idempotency_key_digest,
                request_fingerprint, available_at) VALUES (${w.projectId}, ${winner}, 1, ${H}, ${h.scratch.sql.json([...theirs].sort())}, ${w.owner}, now(),
                ${idempotencyKeyDigest(key)}, ${operationFingerprint('confirmErasure', [w.projectId, H, 1, [...theirs].sort()])}, now())`;
            const asked = counted(t, `${what}, met in flight`, () => confirm(w.projectId, bearer, CONFIRMED, { key }));
            asked.catch(() => {});
            await waitingOnLock(t);
            await held`COMMIT`;
            const { reply, cost } = await asked;
            const expected = answer === 202 ? [202, { status: 'Accepted', erasureId: winner, state: 'confirmed', repeated: true }] : [422, refusal('idempotency_key_reused')];
            assert.deepEqual([reply.status, reply.body, cost], [...expected, '2 and 4'], what);
        } finally {
            held.release();
        }
        assert.deepEqual((await written(w.projectId)).records?.filter((record) => record[0] === winner).length, 1, `${what}: the other's record alone`);
    }
});
