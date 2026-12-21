// The routes of a project's identity classes through the whole binding over a live Postgres (identityRoutes.ts): what each caller is
// answered and what is written -- the inputs, the generations, the audit lines -- for a manual link, a veto, an unmerge and the removal of
// its cut; an identity of another project or of none, an unmerge none of whose vetoes stands, a link across a veto, bodies of one identity
// twice, each refused by its problem; a link then an unmerge
// leaving the classes as they were, the vetoes kept; each asked again with its key, the first answer and nothing written, another request
// under it 422, a key absent or malformed 400; a generation read that is not the current one 409, nothing written; and what each costs,
// its statements on the server's log, its round trips on the relay and its calls to the masker. What two connections decide is the writer's
// (repositories/identityClasses.test.ts). Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { IdentityClasses } from '../../../../packages/surface/src/schemas/identities.ts';
import { apiKeyWorld, newClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { maskerWith, refusal, rows, startHarness, type Harness, type ProofChoice, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const OTHER = 'prj-classes-other';
const ELSEWHERE = '0f0f0f0f0f0f0f0f';
const [A, B, C, D] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c', '0d0d0d0d0d0d0d0d'];
/** The masker's calls the suite's operations made. */
const maskerCalls = { classes: 0, archives: 0 };

before(async () => {
    h = await startHarness({ relay: {}, masker: maskerWith(classesDouble(maskerCalls)) });
    keys = apiKeyWorld(h.scratch);
    await rows(h).project(OTHER, 'owner-classes-other');
    await identities(OTHER, [ELSEWHERE]);
});
after(async () => { await h?.close(); });

async function identities(projectId: string, ids: readonly string[]): Promise<void> {
    for (const id of ids) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
}

let worlds = 0;

/** A project of its own with the Space `s1`: its owner, an administrator by a grant, a member of `s1`, a stranger, and four identities. */
async function classesWorld() {
    const n = ++worlds;
    const w = { projectId: projectIdOf(`classes-${n}`), owner: `owner-c${n}`, admin: `admin-c${n}`, member: `member-c${n}`, stranger: `stranger-c${n}` };
    await rows(h).project(w.projectId, w.owner);
    await rows(h).space(w.projectId, 's1');
    await keys.admin(w.projectId, w.admin, w.owner);
    await rows(h).member(w.projectId, 's1', w.member);
    await rows(h).user(w.stranger);
    await identities(w.projectId, [A, B, C, D]);
    return w;
}
type World = Awaited<ReturnType<typeof classesWorld>>;

const OPERATIONS = ['linkIdentities', 'vetoIdentities', 'unmergeIdentities', 'removeUnmerge'] as const;
type OperationId = typeof OPERATIONS[number];
const PATH: Record<OperationId, string> = {
    linkIdentities: 'identity-links', vetoIdentities: 'identity-vetoes', unmergeIdentities: 'identity-unmerges', removeUnmerge: 'identity-unmerge-removals',
};
const BODY: Record<OperationId, unknown> = {
    linkIdentities: { identity: A, other: B }, vetoIdentities: { identity: A, other: B }, unmergeIdentities: { members: [A], generation: 0 },
    removeUnmerge: { unmerge: 1, generation: 0 },
};

/** An operation asked with the bearer given, none where it is null, under `key`, a key of its own unless given, none where it is null. */
function ask(operation: OperationId, projectId: string, bearer: string | null, body: unknown = BODY[operation], proof?: ProofChoice, key: string | null = randomUUID()): Promise<Reply> {
    return h.request('POST', `/v1/projects/${projectId}/${PATH[operation]}`, {
        headers: { ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }), ...(key === null ? {} : { 'idempotency-key': key }) },
        body, ...(proof === undefined ? {} : { proof }),
    });
}

const admin = async (subject: string) => (await h.signIn(subject, { use: 'admin' })).bearer;
const codeOf = (reply: Reply) => (reply.body as { code?: string } | null)?.code ?? null;
const answerOf = (reply: Reply) => [reply.status, codeOf(reply)];

/** What an operation of this suite could have written: the inputs, the generations and their rows, the audit lines. */
async function written(projectId: string) {
    const [row] = await h.scratch.sql`SELECT
        (SELECT json_agg(json_build_array(entity_id, other_id, vetoed_by, input_version) ORDER BY entity_id, other_id) FROM core.identity_vetoes WHERE project_id = ${projectId}) AS vetoes,
        (SELECT json_agg(json_build_array(entity_id, other_id, linked_by, input_version) ORDER BY entity_id, other_id) FROM core.identity_links WHERE project_id = ${projectId}) AS links,
        (SELECT json_agg(json_build_array(generation, (SELECT json_agg(json_build_array(r.entity_id, r.root_id) ORDER BY r.entity_id) FROM core.identity_roots r
            WHERE r.project_id = g.project_id AND r.generation = g.generation)) ORDER BY generation) FROM core.identity_generations g WHERE g.project_id = ${projectId}) AS generations,
        (SELECT json_agg(json_build_array(actor_id, action, target_doc_path) ORDER BY occurred_at, target_doc_path) FROM core.audit_logs WHERE project_id = ${projectId}) AS audit`;
    return row as { vetoes: unknown[][] | null; links: unknown[][] | null; generations: unknown[][] | null; audit: string[][] | null };
}

/** The callers an operation refuses, each by what it presents, and the answer: in the order a route refuses in. */
const REFUSED: ReadonlyArray<readonly [string, (w: World, key: WrittenKey) => Promise<{ readonly bearer: string | null; readonly proof?: ProofChoice }>, readonly [number, string], (string | undefined)?]> = [
    ['no bearer', async () => ({ bearer: null }), [401, 'unauthorized'], 'no_bearer'],
    ['an edge credential', async () => ({ bearer: `gbe_${'A'.repeat(43)}` }), [401, 'unbound_credential_edge_only']],
    ['an API key of the project, held by its administrator', async (_w, key) => ({ bearer: key.bearer, proof: { key: key.client.privateJwk } }), [401, 'unauthorized'], 'malformed_bearer'],
    ['the owner\'s session with no proof', async (w) => ({ bearer: await admin(w.owner), proof: false }), [401, 'client_proof_missing']],
    ['the owner\'s session with another key\'s proof', async (w) => ({ bearer: await admin(w.owner), proof: { key: newClientKey().privateJwk } }), [401, 'unauthorized'], 'client_proof_invalid'],
    ['a member of a Space', async (w) => ({ bearer: await admin(w.member) }), [403, 'operation_not_permitted']],
    ['a stranger', async (w) => ({ bearer: await admin(w.stranger) }), [403, 'not_a_member']],
    ['another project\'s owner', async () => ({ bearer: await admin('owner-classes-other') }), [403, 'not_a_member']],
    ['the owner, with the data plane\'s session', async (w) => ({ bearer: await h.bearerFor(w.owner) }), [403, 'admin_session_required']],
    ['an administrator, with the data plane\'s session', async (w) => ({ bearer: await h.bearerFor(w.admin) }), [403, 'admin_session_required']],
];

test('each operation by a caller that may not -- no credential, the edge\'s, a key, no proof, another key\'s, a member, a stranger, another project\'s owner, a data plane\'s session: its own answer, and nothing written', { timeout: 60_000 }, async () => {
    const w = await classesWorld();
    await ask('linkIdentities', w.projectId, await admin(w.owner));
    const key = await keys.key({ projectId: w.projectId, appId: await keys.app(w.projectId), heldBy: w.admin, spaceIds: ['s1'], createdAt: new Date(h.clock.now() - 1_000) });
    for (const [who, present, answer, reason] of REFUSED) {
        const presented = await present(w, key);
        const before = await written(w.projectId);
        for (const operation of OPERATIONS) {
            const reply = await ask(operation, w.projectId, presented.bearer, BODY[operation], presented.proof);
            assert.deepEqual([answerOf(reply), reply.body], [[...answer], refusal(answer[1] as 'unauthorized')], `${operation} by ${who}`);
            if (reason !== undefined) assert.deepEqual(h.answered.at(-1)?.outcome, { reason }, `${operation} by ${who}: the reason, the outcome's`);
        }
        assert.deepEqual(await written(w.projectId), before, `${who}: nothing written`);
    }
});

test('a link, a veto, an unmerge and the removal of its cut by the owner and by an administrator: 200 and the declared answer, the classes it leaves at the generation it published, an audit line a row written or lifted', { timeout: 60_000 }, async () => {
    for (const by of ['owner', 'admin'] as const) {
        const w = await classesWorld();
        const bearer = await admin(w[by]);
        const linked = await ask('linkIdentities', w.projectId, bearer, { identity: B, other: A });
        assert.deepEqual([linked.status, linked.body], [200, { generation: 1, classes: [{ root: A, type: 'PERSON', members: [A, B] }], refused: [] }], `a link by the ${by}`);
        assert.ok(IdentityClasses.safeParse(linked.body).success, 'the declared answer');
        await ask('linkIdentities', w.projectId, bearer, { identity: B, other: C });
        const vetoed = await ask('vetoIdentities', w.projectId, bearer, { identity: C, other: A });
        assert.deepEqual([vetoed.status, vetoed.body], [200, {
            generation: 3, classes: [{ root: A, type: 'PERSON', members: [A, B] }, { root: C, type: 'PERSON', members: [C] }], refused: [{ identity: B, other: C, version: 2, reason: 'veto' }],
        }], `a veto by the ${by}, the link it refused said`);
        const parted = await ask('unmergeIdentities', w.projectId, bearer, { members: [B], generation: 3 });
        assert.deepEqual([parted.status, parted.body], [200, { generation: 4, classes: [{ root: A, type: 'PERSON', members: [A] }, { root: B, type: 'PERSON', members: [B, C] }], refused: [] }],
            'B parted from A: the link of B and C the veto refused stands again, its refusal recomputed from the inputs');
        const lifted = await ask('removeUnmerge', w.projectId, bearer, { unmerge: 4, generation: 4 });
        assert.deepEqual([lifted.status, lifted.body], [200, { generation: 5, classes: [{ root: A, type: 'PERSON', members: [A] }, { root: B, type: 'PERSON', members: [B, C] }], refused: [] }],
            'the cut of A and B lifted: the classes of its pair, the link it took out still out');
        assert.ok(IdentityClasses.safeParse(lifted.body).success, 'the declared answer');
        const done = await written(w.projectId);
        assert.deepEqual(done.audit, [
            [w[by], 'identities_linked', `identity_links:${A}:${B}`], [w[by], 'identities_linked', `identity_links:${B}:${C}`],
            [w[by], 'identities_vetoed', `identity_vetoes:${A}:${C}`], [w[by], 'identities_unmerged', `identity_vetoes:${A}:${B}`],
            [w[by], 'identities_unmerge_removed', `identity_vetoes:${A}:${B}`],
        ], 'an audit line a row written or lifted');
        assert.deepEqual([done.links, done.vetoes], [[[B, C, w[by], 2]], [[A, C, w[by], 3]]]);
    }
});

test('a link then an unmerge leave the classes as they were, with the vetoes kept; a link across a veto is refused and said, nothing written', { timeout: 60_000 }, async () => {
    const w = await classesWorld();
    const bearer = await admin(w.owner);
    assert.equal((await ask('linkIdentities', w.projectId, bearer, { identity: A, other: D })).status, 200);
    const parted = await ask('unmergeIdentities', w.projectId, bearer, { members: [D], generation: 1 });
    assert.deepEqual((parted.body as { classes: unknown[] }).classes, [{ root: A, type: 'PERSON', members: [A] }, { root: D, type: 'PERSON', members: [D] }]);
    const after = await written(w.projectId);
    assert.deepEqual([after.links, after.vetoes, after.generations?.at(-1)], [null, [[A, D, w.owner, 2]], [2, null]], 'no link, its veto kept, a generation that links nothing');
    await ask('linkIdentities', w.projectId, bearer, { identity: A, other: B });
    const before = await written(w.projectId);
    const across = await ask('linkIdentities', w.projectId, bearer, { identity: B, other: D });
    assert.deepEqual([answerOf(across), across.body], [[409, 'link_across_veto'], refusal('link_across_veto')]);
    assert.deepEqual(await written(w.projectId), before, 'nothing written, nothing published');
});

test('an identity of another project, or of none, is 404 identity_not_found, an unmerge none of whose vetoes stands 404 unmerge_not_found; a pair of one identity twice, a member twice, an id of no identity\'s form, a generation missing or of no generation\'s form, 400; nothing written', { timeout: 60_000 }, async () => {
    const w = await classesWorld();
    const bearer = await admin(w.owner);
    const before = await written(w.projectId);
    for (const [operation, body] of [
        ['linkIdentities', { identity: A, other: ELSEWHERE }], ['vetoIdentities', { identity: 'ffffffffffffffff', other: A }], ['unmergeIdentities', { members: [ELSEWHERE], generation: 0 }],
    ] as const) {
        assert.deepEqual(answerOf(await ask(operation, w.projectId, bearer, body)), [404, 'identity_not_found'], `${operation}: ${JSON.stringify(body)}`);
    }
    assert.deepEqual(answerOf(await ask('removeUnmerge', w.projectId, bearer, { unmerge: 1, generation: 0 })), [404, 'unmerge_not_found'], 'no unmerge\'s veto stands');
    for (const [operation, body] of [
        ['linkIdentities', { identity: A, other: A }], ['vetoIdentities', { identity: A, other: A }], ['unmergeIdentities', { members: [A, A], generation: 0 }],
        ['linkIdentities', { identity: 'A'.repeat(16), other: B }], ['unmergeIdentities', { members: [], generation: 0 }], ['linkIdentities', { identity: A, other: B, type: 'person' }],
        ['unmergeIdentities', { members: [A] }], ['vetoIdentities', { identity: A, other: B, generation: -1 }], ['linkIdentities', { identity: A, other: B, generation: 1.5 }],
        ['removeUnmerge', { unmerge: 1 }], ['removeUnmerge', { unmerge: 0, generation: 0 }], ['removeUnmerge', { unmerge: 1, generation: 0, members: [A] }],
    ] as const) {
        assert.deepEqual(answerOf(await ask(operation, w.projectId, bearer, body)), [400, 'invalid_request'], `${operation}: ${JSON.stringify(body)}`);
    }
    assert.deepEqual(await written(w.projectId), before);
});

test('each operation asked again with its key and the same request: the same 200 and the first answer, nothing written or published; another request under the key 422; no key or another form 400, before any statement', { timeout: 60_000 }, async () => {
    const w = await classesWorld();
    const bearer = await admin(w.owner);
    for (const [operation, body, other] of [
        ['linkIdentities', { identity: B, other: A }, { identity: A, other: C }], ['vetoIdentities', { identity: C, other: A }, { identity: D, other: A }],
        ['unmergeIdentities', { members: [B], generation: 2 }, { members: [A], generation: 2 }], ['removeUnmerge', { unmerge: 3, generation: 3 }, { unmerge: 3, generation: 4 }],
    ] as const) {
        const key = randomUUID();
        const first = await ask(operation, w.projectId, bearer, body, undefined, key);
        assert.equal(first.status, 200, operation);
        const done = await written(w.projectId);
        const again = await ask(operation, w.projectId, bearer, body, undefined, key);
        assert.deepEqual([again.status, again.body, h.answered.at(-1)?.outcome], [200, first.body, { rows: (first.body as { classes: unknown[] }).classes.length, repeated: true }],
            `${operation}: the first answer, said asked again`);
        const reused = await ask(operation, w.projectId, bearer, other, undefined, key);
        assert.deepEqual([answerOf(reused), reused.body], [[422, 'idempotency_key_reused'], refusal('idempotency_key_reused')], `${operation}: another request under the key`);
        assert.deepEqual(await written(w.projectId), done, `${operation}: nothing written or published asked again, nor under the key reused`);
    }
    const before = await written(w.projectId);
    for (const operation of OPERATIONS) {
        h.log.clear();
        assert.deepEqual(answerOf(await ask(operation, w.projectId, bearer, BODY[operation], undefined, null)), [400, 'idempotency_key_required'], operation);
        assert.deepEqual(answerOf(await ask(operation, w.projectId, bearer, BODY[operation], undefined, randomUUID().toUpperCase())), [400, 'malformed_idempotency_key'], operation);
        assert.deepEqual(h.log.statements(), [], `${operation}: no statement`);
    }
    assert.deepEqual(await written(w.projectId), before);
});

// @lesson -- red without the precondition (identityClasses.ts, `generation_moved`): an unmerge asked again under another key splitting the
// class its members stand in by then; red with it before the key: a retry under its key refused where the first answer is owed.
test('a generation read that is not the project\'s current one is 409 generation_moved for each operation, nothing written; an unmerge asked again under another key is refused so, under its own key answered', { timeout: 60_000 }, async () => {
    const w = await classesWorld();
    const bearer = await admin(w.owner);
    await ask('linkIdentities', w.projectId, bearer, { identity: A, other: B, generation: 0 });
    await ask('linkIdentities', w.projectId, bearer, { identity: B, other: C, generation: 1 });
    const key = randomUUID();
    const parted = await ask('unmergeIdentities', w.projectId, bearer, { members: [C], generation: 2 }, undefined, key);
    assert.deepEqual([parted.status, (parted.body as { generation: number }).generation], [200, 3]);
    await ask('linkIdentities', w.projectId, bearer, { identity: C, other: D, generation: 3 });
    const before = await written(w.projectId);
    for (const [operation, body] of [
        ['unmergeIdentities', { members: [C], generation: 2 }], ['linkIdentities', { identity: A, other: D, generation: 3 }],
        ['vetoIdentities', { identity: A, other: D, generation: 0 }], ['unmergeIdentities', { members: [D], generation: 5 }], ['removeUnmerge', { unmerge: 3, generation: 3 }],
    ] as const) {
        const reply = await ask(operation, w.projectId, bearer, body);
        assert.deepEqual([answerOf(reply), reply.body], [[409, 'generation_moved'], refusal('generation_moved')], `${operation}: ${JSON.stringify(body)}`);
    }
    assert.deepEqual(await written(w.projectId), before, 'nothing written or published: C and D stay one class');
    assert.deepEqual((await ask('unmergeIdentities', w.projectId, bearer, { members: [C], generation: 2 }, undefined, key)).body, parted.body, 'under its key, its first answer');
    const current = await ask('vetoIdentities', w.projectId, bearer, { identity: A, other: D, generation: 4 });
    assert.deepEqual([current.status, (current.body as { generation: number }).generation], [200, 5], 'at the current generation, written');
});

/** A request's statements, as the server logged them, and its round trips on the relay, its connection warm. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ readonly reply: Reply; readonly cost: string; readonly last: string }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().map((text) => text.trim().split(/\s+/).slice(0, 2).join(' ').toLowerCase());
    t.diagnostic(`${what}: ${statements.length} statements, ${roundTrips} round trips: ${JSON.stringify(statements)}`);
    return { reply, cost: `${statements.length} and ${roundTrips}`, last: statements.at(-1) ?? '' };
}

test('what each operation costs: 8 statements, 14 round trips and one call to the masker, committed, as it declares, and asked again with its key 5 and 8 and no call; refused at its caller one statement and two, before any lock or call', { timeout: 60_000 }, async (t) => {
    const w = await classesWorld();
    const bearer = await admin(w.owner);
    await ask('vetoIdentities', w.projectId, bearer, { identity: C, other: D });
    for (const [what, operation, body] of [
        ['a link', 'linkIdentities', { identity: A, other: B }], ['a veto', 'vetoIdentities', { identity: B, other: C }], ['an unmerge', 'unmergeIdentities', { members: [B], generation: 3 }],
        ['a removal', 'removeUnmerge', { unmerge: 4, generation: 4 }],
    ] as const) {
        const key = randomUUID();
        const calls = maskerCalls.classes;
        const { reply, cost, last } = await counted(t, what, () => ask(operation, w.projectId, bearer, body, undefined, key));
        assert.deepEqual([reply.status, cost, last, maskerCalls.classes - calls], [200, '8 and 14', 'commit', 1], what);
        // The level is its client's, named in its BEGIN: no statement of the writer reads it.
        assert.deepEqual(h.log.statements().filter((text) => /transaction_isolation/u.test(text)), [], `${what}: the transaction's level read`);
        const again = await counted(t, `${what} asked again`, () => ask(operation, w.projectId, bearer, body, undefined, key));
        assert.deepEqual([again.reply.status, again.cost, again.last, maskerCalls.classes - calls], [200, '5 and 8', 'commit', 1], `${what} asked again`);
    }
    const data = await h.bearerFor(w.owner);
    for (const operation of OPERATIONS) {
        const calls = maskerCalls.classes;
        const { reply, cost } = await counted(t, `${operation} refused at its caller`, () => ask(operation, w.projectId, data));
        assert.deepEqual([answerOf(reply), cost, maskerCalls.classes - calls], [[403, 'admin_session_required'], '1 and 2', 0], operation);
    }
});
