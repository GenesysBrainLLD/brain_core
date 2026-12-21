// A person's erasure through the CLI and the TypeScript SDK on the real core: proposed with the person's session and under `gb --admin`,
// the proposal printed as the CLI opened it, her candidates at the project's generation; confirmed under `gb --admin` and with an
// administrator's session, asked again with its key, and its state read; each refused by its problem; outside `gb --admin`, and with the
// data plane's session in the SDK, the confirmation refused before any request. A candidate's passage, and what each answer costs, are the
// routes' (services/core/src/http/erasureRoutes.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GenesysBrainError } from '../../packages/sdk/src/index.ts';
import { ERASURE_STEPS } from '../../services/core/src/repositories/erasureInventory.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

// H and H2 hers, to be linked; M an e-mail a write holds beside her; NS that write's namespace.
const [H, H2, M] = ['0c0c0c0c0c0c0c0c', '0c1c1c1c1c1c1c1c', '0e0e0e0e0e0e0e0e'];
const NS = '1'.repeat(16);
const NONE = 'ffffffffffffffff';

/** Her identities as the registry holds them, and M seen beside her in a write of the Space `spaceId`. */
async function hers(world: ClientsWorld, projectId: string, spaceId: string): Promise<void> {
    for (const [id, kind, type] of [[H, 'name', 'PERSON'], [H2, 'name', 'PERSON'], [M, 'email', 'EMAIL']] as const) {
        await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, ${kind}, ${type}, ${id.repeat(4)})`;
    }
    await world.h.scratch.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${projectId}, ${NS}, 'family', ${spaceId}, ${'9'.repeat(32)}, '{}')`;
    for (const id of [H, M]) await world.h.scratch.sql`INSERT INTO core.seen_together (project_id, ns, entity_id) VALUES (${projectId}, ${NS}, ${id})`;
}

type Proposal = { readonly generation: number; readonly identity: string; readonly candidates: ReadonlyArray<{ readonly identity: string; readonly relation: string }> };
type Accepted = { readonly status: string; readonly erasureId: string; readonly state: string; readonly repeated: boolean };

/** Her candidates once H2 is linked to her, at generation 1: none on a page. */
const CANDIDATES = [
    { identity: H, type: 'PERSON', relation: 'class', passage: null }, { identity: H2, type: 'PERSON', relation: 'class', passage: null },
    { identity: M, type: 'EMAIL', relation: 'seen', passage: null },
];

const codeOf = (run: { readonly stdout: string }) => (JSON.parse(run.stdout) as { code: string }).code;

test('a person\'s erasure through gb: proposed with the person\'s session and under gb --admin, as the CLI opened it; confirmed under gb --admin and its state read; refused by its problem, and outside gb --admin before any request', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    await hers(world, projectId, spaceId);
    ok(await world.gb(['--admin', 'identities', 'link', H, H2]), 'gb --admin identities link');
    const answered = world.h.answered.length;
    const outside = await world.gb(['erasures', 'confirm', H, '--generation', '1', '--identities', `${H},${H2}`], person);
    assert.deepEqual([outside.status, codeOf(outside)], [3, 'admin_session_required']);
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.deepEqual(ok(await world.gb(['erasures', 'propose', H], person), 'gb erasures propose'), { generation: 1, identity: H, candidates: CANDIDATES, truncated: false });
    assert.deepEqual(ok(await world.gb(['--admin', 'erasures', 'propose', H2]), 'gb --admin erasures propose'), { generation: 1, identity: H2, candidates: CANDIDATES, truncated: false });
    const confirmed = ok<Accepted>(await world.gb(['--admin', 'erasures', 'confirm', H, '--generation', '1', '--identities', `${M},${H}`]), 'gb --admin erasures confirm');
    assert.deepEqual(confirmed, { status: 'Accepted', erasureId: confirmed.erasureId, state: 'confirmed', repeated: false });
    const read = ok<{ erasureId: string; state: string; steps: ReadonlyArray<{ done: boolean }> }>(await world.gb(['erasures', 'get', confirmed.erasureId], person), 'gb erasures get');
    assert.deepEqual([read.erasureId, read.state, read.steps.map((step) => step.done)], [confirmed.erasureId, 'confirmed', ERASURE_STEPS.map(() => false)]);
    const [{ identities }] = await world.h.scratch.sql<Array<{ identities: string[] }>>`SELECT identities FROM core.person_erasures WHERE project_id = ${projectId}`;
    assert.deepEqual(identities, [H, M], 'the ids the command named');
    for (const [args, code, status] of [
        [['--admin', 'erasures', 'confirm', H, '--generation', '9', '--identities', H], 'generation_not_kept', 2],
        [['--admin', 'erasures', 'confirm', H, '--generation', '1', '--identities', `${H},${NONE}`], 'not_proposed', 2],
        [['erasures', 'propose', NONE], 'identity_not_found', 5],
        [['erasures', 'get', `era_${'0'.repeat(32)}`], 'erasure_not_found', 5],
    ] as const) {
        const run = await world.gb([...args], args[0] === '--admin' ? {} : person);
        assert.deepEqual([run.status, codeOf(run)], [status, code], args.join(' '));
    }
});

test('a person\'s erasure by her account through gb and the SDK: asked with her own session, listed with who asked, confirmed under gb --admin by that subject, alone or beside her identities; another\'s account refused by its problem, and an app\'s key asks none', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    await hers(world, projectId, spaceId);
    const asked = ok<{ requestId: string; kind: string; identity: string | null }>(await world.gb(['requests', 'erasure', '--account'], person), 'gb requests erasure --account');
    assert.deepEqual([asked.kind, asked.identity], ['account', null]);
    const listed = ok<{ data: Array<{ requestId: string; askedBy: { kind: string; id: string } }> }>(await world.gb(['--admin', 'requests', 'list']), 'gb --admin requests list');
    assert.deepEqual(listed.data.map((entry) => [entry.requestId, entry.askedBy]), [[asked.requestId, { kind: 'member', id: PERSON }]]);
    const account = listed.data[0]!.askedBy.id;
    const alone = ok<Accepted>(await world.gb(['--admin', 'erasures', 'confirm', '--account', account]), 'gb --admin erasures confirm --account');
    const read = ok<{ steps: ReadonlyArray<{ name: string; done: boolean }> }>(await world.gb(['erasures', 'get', alone.erasureId], person), 'gb erasures get');
    assert.deepEqual(read.steps.filter((step) => !step.done).map((step) => step.name), ['account', 'lexicons', 'forget', 'record']);
    ok(await world.gb(['--admin', 'erasures', 'confirm', H, '--generation', '0', '--identities', H, '--account', account]), 'both at once');
    const refused = await world.gb(['--admin', 'erasures', 'confirm', '--account', 'TEST-no-one']);
    assert.deepEqual([refused.status, codeOf(refused)], [5, 'account_not_found']);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    assert.equal((await admin.confirmErasure({ projectId, account }) as Accepted).state, 'confirmed');
    const records = await world.h.scratch.sql<Array<{ account: string; identity: string | null }>>`SELECT account, identity FROM core.person_erasures WHERE project_id = ${projectId} ORDER BY confirmed_at, erasure_id`;
    assert.deepEqual(records.map((r) => [r.account, r.identity]).sort(), [[PERSON, H], [PERSON, null], [PERSON, null]].sort());
});

test('a person\'s erasure through the TypeScript SDK: proposed, confirmed under an administrator\'s session and asked again with its key, its state read; refused by its problem; the data plane\'s session proposes, and confirms nothing, refused before any request', async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    await hers(world, projectId, spaceId);
    await admin.linkIdentities({ projectId, identity: H, other: H2 });
    assert.deepEqual(await admin.proposeErasure({ projectId, identity: H }), { generation: 1, identity: H, candidates: CANDIDATES, truncated: false });
    const idempotencyKey = randomUUID();
    const confirmed = await admin.confirmErasure({ projectId, identity: H, generation: 1, identities: [H, H2, M], idempotencyKey }) as Accepted;
    assert.deepEqual([confirmed.state, confirmed.repeated], ['confirmed', false]);
    assert.deepEqual(await admin.confirmErasure({ projectId, identity: H, generation: 1, identities: [M, H2, H], idempotencyKey }), { ...confirmed, repeated: true }, 'its key again');
    const read = await admin.getErasure({ projectId, erasureId: confirmed.erasureId }) as { state: string; generation: number };
    assert.deepEqual([read.state, read.generation], ['confirmed', 1]);
    const refusedBy = (code: string) => (error: unknown) => error instanceof GenesysBrainError && error.code === code;
    await assert.rejects(admin.confirmErasure({ projectId, identity: H, generation: 1, identities: [H, NONE] }), refusedBy('not_proposed'));
    await assert.rejects(admin.getErasure({ projectId, erasureId: `era_${'0'.repeat(32)}` }), refusedBy('erasure_not_found'));
    const signedIn = await world.h.signIn(PERSON);
    const data = world.sdk({ kind: 'session', bearer: signedIn.bearer, clientKey: signedIn.key, use: 'data' });
    assert.deepEqual(((await data.proposeErasure({ projectId, identity: H })) as Proposal).candidates, CANDIDATES, 'the data plane\'s session proposes');
    const answered = world.h.answered.length;
    await assert.rejects(data.confirmErasure({ projectId, identity: H, generation: 1, identities: [H] }), refusedBy('admin_session_required'));
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
});
