// decideSpaceWrite: one test per refusal, the order that decides what a refused caller learns, and an API key's write: its operation
// first, its write cone where a subject's facts are, and a subject's facts refused for it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY_OPERATIONS, type ApiKeyCaller, type KeyOperation } from './spaceRead.ts';
import { SPACE_WRITE_REFUSALS, administersProject, decideSpaceWrite, type SpaceWriteFacts, type SpaceWriteRefusal, type SpaceWriteRequest } from './spaceWrite.ts';

/** A member writing into an active Space at epoch 0. Each test breaks one fact. */
const member = (patch: Partial<SpaceWriteFacts> = {}): SpaceWriteFacts => ({
    project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false },
    cluster: { state: 'active', currentEpoch: 0 },
    subjectIsClusterMember: true,
    ...patch,
});

test('a live member of an active Space at the current epoch may write', () => {
    assert.deepEqual(decideSpaceWrite(member(), { suppliedEpoch: 0 }), { allowed: true, currentEpoch: 0 });
});

test('the owner and an administrator may write without a membership row', () => {
    for (const project of [
        { status: 'active', state: 'active', subjectIsOwner: true, subjectIsAdministrator: false },
        { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: true },
    ]) {
        const facts = member({ project, subjectIsClusterMember: false });
        assert.equal(decideSpaceWrite(facts, { suppliedEpoch: 0 }).allowed, true);
    }
});

test('refusal: project_not_found when the project row is absent or tombstoned', () => {
    assert.deepEqual(decideSpaceWrite(member({ project: null }), { suppliedEpoch: 0 }),
        { allowed: false, reason: 'project_not_found' });
});

test('refusal: not_a_member for a subject who is neither administrator nor member', () => {
    assert.deepEqual(decideSpaceWrite(member({ subjectIsClusterMember: false }), { suppliedEpoch: 0 }),
        { allowed: false, reason: 'not_a_member' });
});

test('refusal: project_not_active for an inactive or suspended project', () => {
    for (const status of ['inactive', 'suspended']) {
        const facts = member({ project: { status, state: 'active', subjectIsOwner: true, subjectIsAdministrator: false } });
        assert.deepEqual(decideSpaceWrite(facts, { suppliedEpoch: 0 }), { allowed: false, reason: 'project_not_active' });
    }
});

// @lesson -- red with the mark left out of the decision (spaceWrite.ts): a writer refused in a project its account is closing is not told that it is still read.
test('@lesson refusal: project_not_active for a read_only project, marked readOnly, to a subject and to a key alike; no other status is so marked', () => {
    const project = { status: 'read_only', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false };
    const marked = { allowed: false, reason: 'project_not_active', readOnly: true };
    assert.deepEqual(decideSpaceWrite(member({ project: { ...project, subjectIsOwner: true } }), { suppliedEpoch: 0 }), marked);
    assert.deepEqual(decideSpaceWrite(keyFacts({ project }), asKey(key())), marked);
    assert.deepEqual(decideSpaceWrite(member({ project, subjectIsClusterMember: false }), { suppliedEpoch: 0 }), { allowed: false, reason: 'not_a_member' }, 'a stranger is told nothing of it');
});

test('refusal: project_frozen when the project is frozen', () => {
    // A project is frozen once its single-administrator grace period has expired without a second administrator accepting: it takes
    // no write and keeps its reads open. Nothing sets the state yet, so no other path reaches the refusal: this test holds it.
    const facts = member({ project: { status: 'active', state: 'frozen', subjectIsOwner: true, subjectIsAdministrator: false } });
    assert.deepEqual(decideSpaceWrite(facts, { suppliedEpoch: 0 }), { allowed: false, reason: 'project_frozen' });
});

test('refusal: space_not_found when the Space does not exist in the project', () => {
    const facts = member({ cluster: null, project: { status: 'active', state: 'active', subjectIsOwner: true, subjectIsAdministrator: false } });
    assert.deepEqual(decideSpaceWrite(facts, { suppliedEpoch: 0 }), { allowed: false, reason: 'space_not_found' });
});

test('refusal: space_rekeying while a rekey is in progress, carrying the current epoch', () => {
    const facts = member({ cluster: { state: 'rekeying', currentEpoch: 3 } });
    assert.deepEqual(decideSpaceWrite(facts, { suppliedEpoch: 3 }),
        { allowed: false, reason: 'space_rekeying', currentEpoch: 3 });
});

test('refusal: stale_epoch when the supplied epoch is not the current one', () => {
    const facts = member({ cluster: { state: 'active', currentEpoch: 2 } });
    assert.deepEqual(decideSpaceWrite(facts, { suppliedEpoch: 1 }),
        { allowed: false, reason: 'stale_epoch', currentEpoch: 2 });
    assert.equal(decideSpaceWrite(facts, { suppliedEpoch: 3 }).allowed, false, 'an epoch from the future is stale too');
});

test('a non-member learns nothing about the Space: membership is refused before existence, rekey or epoch', () => {
    for (const cluster of [null, { state: 'rekeying', currentEpoch: 9 }, { state: 'active', currentEpoch: 9 }]) {
        const facts = member({ subjectIsClusterMember: false, cluster });
        assert.deepEqual(decideSpaceWrite(facts, { suppliedEpoch: 0 }), { allowed: false, reason: 'not_a_member' });
    }
});

test('the whole order: over every combination of facts, the refusal is the first check that fails', () => {
    // @lesson -- the order is written out here, apart from the function, and every combination of facts held to it: the status or
    // frozen check above membership would tell an outsider the project's lifecycle, frozen with a status code of its own, and
    // rekeying swapped with the stale epoch, or frozen with status, would name another refusal. An API key's two checks are written
    // in too: its operation first, and its scope where a subject's facts are.
    const order: ReadonlyArray<readonly [SpaceWriteRefusal, (f: SpaceWriteFacts, r: SpaceWriteRequest) => boolean]> = [
        ['operation_not_permitted', (_f, r) => r.caller !== undefined && !r.caller.operations.includes('ingest')],
        ['project_not_found', (f) => f.project === null],
        ['not_a_member', (f, r) => (r.caller !== undefined
            ? r.caller.projectId !== r.projectId || !r.caller.spaceIds.includes(r.spaceId)
            : !f.project!.subjectIsOwner && !f.project!.subjectIsAdministrator && !f.subjectIsClusterMember)],
        ['project_not_active', (f) => f.project!.status !== 'active'],
        ['project_frozen', (f) => f.project!.state === 'frozen'],
        ['space_not_found', (f) => f.cluster === null],
        ['space_rekeying', (f) => f.cluster!.state === 'rekeying'],
        ['stale_epoch', (f, r) => r.suppliedEpoch !== f.cluster!.currentEpoch],
    ];
    assert.deepEqual(order.map(([reason]) => reason).sort(), [...SPACE_WRITE_REFUSALS].sort());
    const projects: SpaceWriteFacts['project'][] = [null];
    for (const status of ['active', 'inactive', 'suspended', 'read_only']) {
        for (const state of ['active', 'frozen']) {
            for (const subjectIsOwner of [false, true]) {
                for (const subjectIsAdministrator of [false, true]) projects.push({ status, state, subjectIsOwner, subjectIsAdministrator });
            }
        }
    }
    const clusters: SpaceWriteFacts['cluster'][] = [null];
    for (const state of ['active', 'rekeying']) for (const currentEpoch of [0, 1]) clusters.push({ state, currentEpoch });
    // The keys: with ingest or without it, in a Space of theirs, outside their Spaces, or of another project.
    const keys = (suppliedEpoch: number): SpaceWriteRequest[] => [['ingest'], ['search']].flatMap((operations) => [
        { suppliedEpoch, caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['s1'], readSpaceIds: ['s2'], operations: operations as KeyOperation[] }, projectId: 'prj', spaceId: 's1' },
        { suppliedEpoch, caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['s1'], readSpaceIds: ['s2'], operations: operations as KeyOperation[] }, projectId: 'prj', spaceId: 's2' },
        { suppliedEpoch, caller: { kind: 'api_key', projectId: 'prj_other', spaceIds: ['s1'], readSpaceIds: [], operations: operations as KeyOperation[] }, projectId: 'prj', spaceId: 's1' },
    ]);
    let keyCases = 0;
    for (const project of projects) {
        for (const cluster of clusters) {
            for (const subjectIsClusterMember of [false, true]) {
                for (const suppliedEpoch of [0, 1]) {
                    const facts = { project, cluster, subjectIsClusterMember };
                    // A key's facts hold no subject's: the others are refused for it, thrown (a test of its own).
                    const keyFactsOnly = !subjectIsClusterMember && project?.subjectIsOwner !== true && project?.subjectIsAdministrator !== true;
                    for (const request of [{ suppliedEpoch } as SpaceWriteRequest, ...(keyFactsOnly ? keys(suppliedEpoch) : [])]) {
                        const expected = order.find(([, fails]) => fails(facts, request))?.[0] ?? 'allowed';
                        const decision = decideSpaceWrite(facts, request);
                        assert.equal(decision.allowed ? 'allowed' : decision.reason, expected, JSON.stringify({ ...facts, request }));
                        if (request.caller !== undefined) keyCases += 1;
                    }
                }
            }
        }
    }
    assert.ok(keyCases > 0, 'the keys were decided');
});

test('every declared refusal is reachable, and nothing outside the set is returned', () => {
    const seen = new Set<string>();
    const projects = [null,
        { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false },
        { status: 'suspended', state: 'active', subjectIsOwner: true, subjectIsAdministrator: false },
        { status: 'active', state: 'frozen', subjectIsOwner: true, subjectIsAdministrator: false },
        { status: 'active', state: 'active', subjectIsOwner: true, subjectIsAdministrator: false }];
    const clusters = [null, { state: 'rekeying', currentEpoch: 0 }, { state: 'active', currentEpoch: 0 }, { state: 'active', currentEpoch: 1 }];
    for (const project of projects) {
        for (const cluster of clusters) {
            for (const subjectIsClusterMember of [false, true]) {
                const d = decideSpaceWrite({ project, cluster, subjectIsClusterMember }, { suppliedEpoch: 0 });
                if (!d.allowed) {
                    assert.ok((SPACE_WRITE_REFUSALS as readonly string[]).includes(d.reason), d.reason);
                    seen.add(d.reason);
                }
            }
        }
    }
    // A key without ingest: the one refusal no subject meets.
    const keyless = decideSpaceWrite({ project: null, cluster: null, subjectIsClusterMember: false },
        { suppliedEpoch: 0, caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['s1'], readSpaceIds: [], operations: ['search'] }, projectId: 'prj', spaceId: 's1' });
    if (!keyless.allowed) seen.add(keyless.reason);
    assert.deepEqual([...seen].sort(), [...SPACE_WRITE_REFUSALS].sort());
});

// ------------------------------------------------------------------------------------------------- an API key

/** A key's facts: no subject's, for no subject is read for a key. Each test breaks one fact. */
const keyFacts = (patch: Partial<SpaceWriteFacts> = {}): SpaceWriteFacts => member({
    project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false }, subjectIsClusterMember: false, ...patch,
});
const key = (spaceIds: string[] = ['s1', 's2'], operations: readonly KeyOperation[] = KEY_OPERATIONS, projectId = 'prj', readSpaceIds: string[] = []): ApiKeyCaller => ({
    kind: 'api_key', projectId, spaceIds, readSpaceIds, operations,
});
const asKey = (caller: ApiKeyCaller, spaceId = 's1', projectId = 'prj') => ({ suppliedEpoch: 0, caller, projectId, spaceId });

test('an API key with ingest writes into each of its Spaces of its project, with no subject\'s fact read', () => {
    for (const spaceId of ['s1', 's2']) assert.deepEqual(decideSpaceWrite(keyFacts(), asKey(key(), spaceId)), { allowed: true, currentEpoch: 0 });
});

test('refusal: operation_not_permitted for a key without ingest, before anything about the project, not even whether it exists', () => {
    for (const facts of [keyFacts(), keyFacts({ project: null }), keyFacts({ cluster: null })]) {
        for (const operations of [[], ['search'], ['search', 'chat', 'history']] as KeyOperation[][]) {
            assert.deepEqual(decideSpaceWrite(facts, asKey(key(['s1'], operations))), { allowed: false, reason: 'operation_not_permitted' });
        }
    }
});

test('refusal: not_a_member for a key in a Space outside its own, or in a request for another project, at the place a subject meets it', () => {
    assert.deepEqual(decideSpaceWrite(keyFacts(), asKey(key(['s1']), 's2')), { allowed: false, reason: 'not_a_member' });
    assert.deepEqual(decideSpaceWrite(keyFacts(), asKey(key(['s1'], KEY_OPERATIONS, 'prj_other'), 's1')), { allowed: false, reason: 'not_a_member' });
    // A Space outside the key's that is not there, or is rekeying, tells it nothing: not_a_member first, as for a subject.
    assert.deepEqual(decideSpaceWrite(keyFacts({ cluster: null }), asKey(key(['s1']), 's9')), { allowed: false, reason: 'not_a_member' });
    assert.deepEqual(decideSpaceWrite(keyFacts({ cluster: { state: 'rekeying', currentEpoch: 3 } }), asKey(key(['s1']), 's9')), { allowed: false, reason: 'not_a_member' });
    // A project that is not there is answered first, to a key as to anyone.
    assert.deepEqual(decideSpaceWrite(keyFacts({ project: null }), asKey(key(['s1']), 's9')), { allowed: false, reason: 'project_not_found' });
});

// @lesson -- a key reads in its read cone and never writes there. Red with the write gate admitting a Space of the read cone.
test('@lesson a key writes in its write cone alone: a Space of its read cone alone is not_a_member, before anything about the Space, as one of neither', () => {
    const reader = key(['s1'], KEY_OPERATIONS, 'prj', ['r1']);
    assert.deepEqual(decideSpaceWrite(keyFacts(), asKey(reader, 's1')), { allowed: true, currentEpoch: 0 }, 'the control: its write cone');
    assert.deepEqual(decideSpaceWrite(keyFacts(), asKey(reader, 'r1')), { allowed: false, reason: 'not_a_member' });
    assert.deepEqual(decideSpaceWrite(keyFacts({ cluster: { state: 'rekeying', currentEpoch: 3 } }), asKey(reader, 'r1')), { allowed: false, reason: 'not_a_member' });
    assert.deepEqual(decideSpaceWrite(keyFacts(), asKey(key(['s1', 'r1'], KEY_OPERATIONS, 'prj', ['r1']), 'r1')), { allowed: true, currentEpoch: 0 }, 'a Space of both cones');
});

test('past its scope, a key meets the refusals a subject meets, in the same order', () => {
    const p = (patch: object) => ({ project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false, ...patch } });
    assert.deepEqual(decideSpaceWrite(keyFacts(p({ status: 'suspended' })), asKey(key())), { allowed: false, reason: 'project_not_active' });
    assert.deepEqual(decideSpaceWrite(keyFacts(p({ state: 'frozen' })), asKey(key())), { allowed: false, reason: 'project_frozen' });
    assert.deepEqual(decideSpaceWrite(keyFacts({ cluster: null }), asKey(key())), { allowed: false, reason: 'space_not_found' });
    assert.deepEqual(decideSpaceWrite(keyFacts({ cluster: { state: 'rekeying', currentEpoch: 3 } }), asKey(key())),
        { allowed: false, reason: 'space_rekeying', currentEpoch: 3 });
    assert.deepEqual(decideSpaceWrite(keyFacts({ cluster: { state: 'active', currentEpoch: 3 } }), asKey(key())),
        { allowed: false, reason: 'stale_epoch', currentEpoch: 3 });
});

test('a key passes no ownership check: facts read for a subject -- its holder\'s, an owner or an administrator or a member -- are refused for it, thrown', () => {
    const p = (patch: object) => ({ project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false, ...patch } });
    for (const facts of [keyFacts(p({ subjectIsOwner: true })), keyFacts(p({ subjectIsAdministrator: true })), keyFacts({ subjectIsClusterMember: true })]) {
        assert.throws(() => decideSpaceWrite(facts, asKey(key())), TypeError);
        // The same facts admit a subject: the refusal is the key's alone.
        assert.equal(decideSpaceWrite(facts, { suppliedEpoch: 0 }).allowed, true);
    }
});

// @lesson -- red with the mandate read off a key's facts, or off the owner's alone (spaceWrite.ts, administersProject): a key whose facts
// say an owner is then given the mandate, or an administrator's write is denied it.
test('@lesson the project\'s mandate is a subject\'s that owns or administers the project, on its facts; a key\'s never, whatever its facts say; a member\'s and no project\'s, none', () => {
    const owner = member({ project: { status: 'active', state: 'active', subjectIsOwner: true, subjectIsAdministrator: false } });
    const administrator = member({ project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: true } });
    assert.deepEqual([administersProject(owner, 'subject'), administersProject(administrator, 'subject'), administersProject(member(), 'subject'),
        administersProject(member({ project: null }), 'subject')], [true, true, false, false]);
    assert.deepEqual([administersProject(owner, 'api_key'), administersProject(administrator, 'api_key')], [false, false], 'a key never');
});
