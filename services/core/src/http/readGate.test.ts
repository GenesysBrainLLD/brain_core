// The Spaces a request names, compared with the candidates its first statement read (readGate.ts), with no database: in random worlds -- every
// reader, project state and Space, one to four asked, some unreadable -- the answer is the kernel's request gate's on facts read for those
// Spaces, a membership whose Space is gone read as none; a refusal names positions and never a Space; and what is admitted is the candidates'
// own. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideRequestRead, type KeyOperation, type SpaceReadCaller, type SpaceReadFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { PROJECT_READ_ONLY } from '../../../../packages/surface/src/index.ts';
import type { CandidateSpace, ProjectReadFacts, ViewCandidates } from '../repositories/spaceReadFacts.ts';
import { decideSpaces } from './readGate.ts';

/** A deterministic generator: the same worlds every run, so a failure names a world that can be run again. */
function generator(seed: number) {
    let x = seed >>> 0;
    const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
    return {
        int: (n: number) => next() % n,
        pick<T>(items: readonly T[]): T { return items[next() % items.length]!; },
        coin: (p = 0.5) => (next() % 1000) / 1000 < p,
    };
}

const PRJ = 'prj';
const SPACE_IDS = ['s1', 's2', 's3', 's4', 's5'] as const;
/** What a client may write where a Space's id is asked: a Space of the project, an absent one, a person's name in a Space's form. */
const ASKED = [...SPACE_IDS, 'absent', 'ilvana_torsk'] as const;

/** A Space of a world: its row's state and rotation, which the gate's facts read nothing of, its epoch, and whether its row is live. */
type Space = { readonly spaceId: string; readonly state: string; readonly accessRekey: boolean; readonly epoch: number; readonly live: boolean };
type World = {
    readonly project: ProjectReadFacts['project']; readonly spaces: readonly Space[]; readonly members: ReadonlySet<string>; readonly caller: SpaceReadCaller; readonly asked: readonly string[];
};

function world(seed: number): World {
    const g = generator(seed * 7919 + 1);
    const spaces = SPACE_IDS.filter(() => g.coin(0.85)).map((spaceId) => ({
        spaceId, state: g.pick(['active', 'rekeying']), accessRekey: g.coin(0.3), epoch: g.int(9), live: g.coin(0.75),
    }));
    const role = g.pick(['owner', 'administrator', 'member', 'member', 'stranger', 'key', 'key']);
    const asked: string[] = [];
    for (const n = 1 + g.int(4); asked.length < n;) {
        const id = g.pick(ASKED);
        if (!asked.includes(id)) asked.push(id);
    }
    const caller: SpaceReadCaller = role === 'key'
        ? { kind: 'api_key', projectId: g.coin(0.85) ? PRJ : 'prj-other', spaceIds: ASKED.filter(() => g.coin(0.6)), readSpaceIds: ASKED.filter(() => g.coin(0.3)), operations: g.coin(0.85) ? ['search', 'ingest'] : ['ingest'] as KeyOperation[] }
        : { kind: 'subject', subject: role };
    return {
        project: g.coin(0.06) ? null : { status: g.pick(['active', 'active', 'active', 'inactive', 'suspended', 'read_only']), incarnationId: 'inc', subjectIsOwner: role === 'owner', subjectIsAdministrator: role === 'administrator' },
        spaces, members: new Set(role === 'member' ? spaces.filter(() => g.coin(0.7)).map((space) => space.spaceId) : []), caller, asked,
    };
}

/** The facts read for the Spaces asked, Space by Space: a membership where the Space is live. */
function factsFor(w: World): SpaceReadFacts {
    const subject = w.caller.kind === 'subject' ? w.caller.subject : null;
    if (w.project === null) return { projectId: PRJ, subject, project: null };
    return {
        projectId: PRJ, subject, project: w.project,
        spaces: w.asked.map((spaceId) => {
            const held = w.spaces.find((space) => space.spaceId === spaceId);
            const live = held?.live === true;
            return { spaceId, subjectIsMember: live && w.members.has(spaceId), live };
        }),
    };
}

/** The candidates as the first statement reads them: every live Space with the membership, or a key's two cones, a Space of both once, one gone read as none. */
function candidatesOf(w: World): ViewCandidates {
    const none = { space: null, published: null, unpublished: null };
    const candidate = (space: Space | undefined, spaceId: string, subjectIsMember: boolean): CandidateSpace => ({
        facts: { spaceId, subjectIsMember, live: space?.live === true },
        currentEpoch: space?.live === true ? space.epoch : null, generations: none,
    });
    const { caller } = w;
    const spaces = caller.kind === 'api_key' ? [...new Set([...caller.spaceIds, ...caller.readSpaceIds])].map((id) => candidate(w.spaces.find((space) => space.spaceId === id), id, false))
        : w.spaces.filter((space) => space.live).map((space) => candidate(space, space.spaceId, w.members.has(space.spaceId)));
    return { spaces, catalog: null };
}

const factsOf = (w: World): ProjectReadFacts => ({ projectId: PRJ, subject: w.caller.kind === 'subject' ? w.caller.subject : null, project: w.project });
const said = (decided: ReturnType<typeof decideSpaces>) => (decided.admitted ? 'admitted' : String(decided.answer.body.code));

// @lesson -- red with a Space the candidates do not hold read as the first's, with the membership of a candidate not read, with a key's
// operation not asked, with the positions of another list's order, and with a Space named in the refusal.
test('@lesson in random worlds the answer is the gate\'s on facts read for the Spaces asked, the positions of those it is about in their place; a member whose membership outlives a deleted Space is told not_a_member, the project active or not', () => {
    const counts = new Map<string, number>();
    const outlived = new Map<string, number>();
    for (let seed = 1; seed <= 20_000; seed++) {
        const w = world(seed);
        const request = { projectId: PRJ, caller: w.caller, spaceIds: w.asked, callsNoModel: seed % 2 === 0, ...(w.caller.kind === 'api_key' ? { operation: 'search' as const } : {}) };
        const gate = decideRequestRead(factsFor(w), request);
        const decided = decideSpaces({ facts: factsOf(w), candidates: candidatesOf(w), caller: w.caller, callsNoModel: request.callsNoModel }, w.asked);
        const what = `world ${seed}: ${JSON.stringify({ ...w, members: [...w.members] })}`;
        assert.equal(said(decided), gate.admitted ? 'admitted' : gate.reason, what);
        if (decided.admitted) {
            assert.ok(gate.admitted);
            assert.deepEqual(decided, { admitted: true, scope: gate.scope, incarnation: 'inc', currentEpoch: w.spaces.find((space) => space.spaceId === w.asked[0])!.epoch }, what);
        } else {
            assert.ok(!gate.admitted);
            const positions = (gate.spaceIds ?? []).map((id) => w.asked.indexOf(id));
            assert.deepEqual(decided.answer.body.spacePositions, positions.length === 0 ? undefined : positions, what);
            assert.equal(decided.answer.body.detail, gate.readOnly === true ? PROJECT_READ_ONLY : undefined, what);
            const answer = JSON.stringify(decided.answer);
            assert.deepEqual(w.asked.filter((id) => answer.includes(id)), [], `${what}: no Space named`);
            assert.deepEqual(decided.answer.outcome, { refusal: gate.reason }, what);
        }
        counts.set(said(decided), (counts.get(said(decided)) ?? 0) + 1);
        const gone = w.asked.filter((id) => w.members.has(id) && w.spaces.some((space) => space.spaceId === id && !space.live));
        if (gone.length === 0 || w.project === null) continue;
        assert.ok(!decided.admitted);
        const { code, spacePositions } = decided.answer.body as { readonly code: string; readonly spacePositions: readonly number[] };
        assert.deepEqual([code, gone.filter((id) => !spacePositions.includes(w.asked.indexOf(id)))], ['not_a_member', []], what);
        outlived.set(w.project.status, (outlived.get(w.project.status) ?? 0) + 1);
    }
    // Every answer met, and a membership of a gone Space in a project of every state.
    assert.deepEqual([...counts.keys()].sort(), ['admitted', 'not_a_member', 'operation_not_permitted', 'project_not_active', 'project_not_found', 'space_not_found']);
    assert.deepEqual([...outlived.keys()].sort(), ['active', 'inactive', 'read_only', 'suspended']);
    assert.ok([...counts.values(), ...outlived.values()].every((n) => n >= 100), JSON.stringify([[...counts], [...outlived]]));
});

test('@lesson one Space refused among readable ones: its position alone, whatever its place, a refusal of no Space naming none, a list the gate does not take an issue of it', () => {
    const member: SpaceReadCaller = { kind: 'subject', subject: 'member' };
    const project = { status: 'active', incarnationId: 'inc', subjectIsOwner: false, subjectIsAdministrator: false };
    const held = (spaceId: string, subjectIsMember: boolean, currentEpoch = 0): CandidateSpace => ({
        facts: { spaceId, subjectIsMember, live: true }, currentEpoch, generations: { space: null, published: null, unpublished: null },
    });
    const candidates: ViewCandidates = { spaces: [held('a', true, 3), held('b', true, 4), held('shut', false)], catalog: null };
    const of = { facts: { projectId: PRJ, subject: 'member', project }, candidates, caller: member };
    const refused = (spaceIds: readonly string[], on: Parameters<typeof decideSpaces>[0] = of) => {
        const decided = decideSpaces(on, spaceIds);
        assert.ok(!decided.admitted);
        return [decided.answer.status, decided.answer.body.code, decided.answer.body.spacePositions ?? decided.answer.body.issues];
    };
    assert.deepEqual(refused(['shut']), [403, 'not_a_member', [0]]);
    assert.deepEqual(refused(['a', 'shut', 'b']), [403, 'not_a_member', [1]]);
    assert.deepEqual(refused(['a', 'ilvana_torsk', 'b', 'shut']), [403, 'not_a_member', [1, 3]]);
    const owner = { ...of, facts: { ...of.facts, project: { ...project, subjectIsOwner: true } } };
    assert.deepEqual(refused(['shut', 'a', 'ilvana_torsk'], owner), [404, 'space_not_found', [2]], 'a reader of every Space: one the project does not hold');
    const suspended = { ...of, facts: { ...of.facts, project: { ...project, status: 'suspended' } } };
    assert.deepEqual(refused(['a'], suspended), [403, 'project_not_active', undefined]);
    const closing = { ...of, facts: { ...of.facts, project: { ...project, status: 'read_only' } } };
    assert.deepEqual(refused(['a'], closing), [403, 'project_not_active', undefined], 'a read that does not say it calls no model');
    assert.equal(decideSpaces({ ...closing, callsNoModel: true }, ['a']).admitted, true);
    assert.deepEqual(refused(['a'], { ...of, facts: { ...of.facts, project: null } }), [404, 'project_not_found', undefined]);
    for (const [spaceIds, code] of [[[], 'no_scope'], [[' a'], 'malformed_space_id'], [Array.from({ length: 51 }, (_, i) => `s${i}`), 'scope_too_large']] as const) {
        assert.deepEqual(refused(spaceIds), [400, 'invalid_request', [{ path: '/spaces', code }]], code);
    }
    // Admitted: in the order asked, the first's epoch, whatever the candidates' order.
    assert.deepEqual(decideSpaces(of, ['b', 'a']), { admitted: true, scope: { projectId: PRJ, clusterIds: ['b', 'a'] }, incarnation: 'inc', currentEpoch: 4 });
});
