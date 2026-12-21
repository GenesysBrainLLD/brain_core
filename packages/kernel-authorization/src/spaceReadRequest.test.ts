// The request's read gate, decideRequestRead, held case by case to the answer the rule gives, written beside each case with its reason
// in its name and never computed by a second rule here, so that a change of the gate shows as the cases it turns red. A case is a
// request, a subject's or a key's with its two cones, and the rows the one statement finds for it: the project's, each Space's live
// row, the reader's ownership, grant and memberships. The cases cross what the gate reads, each check against those after it, and what
// it does not: a rekey, an access rotation, the incarnation. A refused list is answered before any row, so it is asked on worlds that
// would each answer otherwise. The controls are deliberately wrong gates, one per check and per order, each refuted by some case.
// spaceRead.test.ts holds the gate's refusals and its order; services/core/src/repositories/spaceReadFacts.test.ts reads the facts off rows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {
    KEY_OPERATIONS, decideRequestRead, type ApiKeyCaller, type SpaceReadDecision, type SpaceReadFacts, type SpaceReadRefusal, type SpaceReadRequest,
    type SpaceReadSpaceFacts,
} from './spaceRead.ts';

const PROJECT = 'prj_request';
const INCARNATION = '00000000-0000-4000-8000-000000000001';
const ANOTHER_INCARNATION = '00000000-0000-4000-8000-000000000002';
const READER = 'reader';

// ------------------------------------------------------------------------------- the world: what the one statement finds

type ProjectFacts = Exclude<SpaceReadFacts['project'], null>;

/** An active project of INCARNATION, which the reader neither owns nor administers; a case changes what it needs. */
const project = (patch: Partial<ProjectFacts> = {}): ProjectFacts => ({
    status: 'active', incarnationId: INCARNATION, subjectIsOwner: false, subjectIsAdministrator: false, ...patch,
});

/** How a Space with a live row stands, and what the one statement reads of it so: a live row, whatever its rekey or its access rotation. */
const STANDING = { settled: true, rekeying: true, rotating: true } as const;

/**
 * The rows: the project's, or none for one absent or tombstoned; the Spaces with a live row, an id not listed having none, absent or
 * tombstoned alike; and the Spaces the reader holds a live membership in.
 */
type World = { readonly project: ProjectFacts | null; readonly spaces?: Readonly<Record<string, keyof typeof STANDING>>; readonly held?: readonly string[] };

const dedupe = (ids: readonly string[]): string[] => [...new Set(ids)];

/** The facts of `world` read for `request`: its Spaces deduplicated in their order, and for a key no subject's fact, none being read. */
function factsOf(world: World, request: SpaceReadRequest): SpaceReadFacts {
    const subject = request.caller.kind === 'subject' ? request.caller.subject : null;
    if (world.project === null) return { projectId: PROJECT, subject, project: null };
    const { spaces = {}, held = [] } = world;
    return {
        projectId: PROJECT,
        subject,
        project: subject === null ? { ...world.project, subjectIsOwner: false, subjectIsAdministrator: false } : world.project,
        spaces: dedupe(request.spaceIds).map((spaceId): SpaceReadSpaceFacts => ({
            spaceId,
            subjectIsMember: subject !== null && held.includes(spaceId),
            live: Object.hasOwn(spaces, spaceId) && STANDING[spaces[spaceId]!],
        })),
    };
}

/** The reader holds a live membership in s1, s2 and s3, each settled. */
const MEMBER: World = { project: project(), spaces: { s1: 'settled', s2: 'settled', s3: 'settled' }, held: ['s1', 's2', 's3'] };
const OUTSIDER: World = { ...MEMBER, held: [] };
const OWNER: World = { ...OUTSIDER, project: project({ subjectIsOwner: true }) };
const ADMINISTRATOR: World = { ...OUTSIDER, project: project({ subjectIsAdministrator: true }) };
/** A key's Spaces: s1 of its write cone, r1 of its read cone, x1 of neither, each settled. */
const CONES: World = { project: project(), spaces: { s1: 'settled', r1: 'settled', x1: 'settled' } };

// ------------------------------------------------------------------------------- the requests and the answers

const asReader = (spaceIds: readonly string[]): SpaceReadRequest => ({ projectId: PROJECT, caller: { kind: 'subject', subject: READER }, spaceIds });

/** A key given every operation, writing in `write` and reading what others published in `read` too, asking `spaceIds` for a search. */
const asKey = (spaceIds: readonly string[], write: readonly string[], read: readonly string[] = [], projectId = PROJECT): SpaceReadRequest => ({
    projectId: PROJECT, caller: { kind: 'api_key', projectId, spaceIds: write, readSpaceIds: read, operations: KEY_OPERATIONS }, spaceIds, operation: 'search',
});

const admitted = (...clusterIds: string[]): SpaceReadDecision => ({ admitted: true, scope: { projectId: PROJECT, clusterIds } });
const refused = (reason: SpaceReadRefusal, ...spaceIds: string[]): SpaceReadDecision =>
    (spaceIds.length === 0 ? { admitted: false, reason } : { admitted: false, reason, spaceIds });

/** Ids no Space row and no membership holds. */
const UNHELD = Array.from({ length: 48 }, (_, i) => `n${i}`);
/** Fifty distinct entries: s1, s2, s3 and forty-seven unheld ids. */
const FIFTY = ['s1', 's2', 's3', ...UNHELD.slice(0, 47)];
const cycle = (n: number): string[] => Array.from({ length: n }, (_, i) => ['s1', 's2', 's3'][i % 3]!);
const repeat = (id: string, n: number): string[] => Array.from({ length: n }, () => id);

// ------------------------------------------------------------------------------- the cases

/** The lists refused as sent, each asked on every world of ANY_ROWS. */
const LISTS: ReadonlyArray<readonly [name: string, spaceIds: readonly string[], answer: SpaceReadDecision]> = [
    ['an empty list is no_scope', [], refused('no_scope')],
    ['an empty entry alone is malformed_space_id', [''], refused('malformed_space_id')],
    ['two empty entries are malformed_space_id', ['', ''], refused('malformed_space_id')],
    ['an empty entry first is malformed_space_id', ['', 's1'], refused('malformed_space_id')],
    ['an empty entry between two Spaces is malformed_space_id', ['s1', '', 's2'], refused('malformed_space_id')],
    ['an empty entry last is malformed_space_id', ['s1', ''], refused('malformed_space_id')],
    ['fifty entries, the last empty, are malformed_space_id: within the cap, each entry is read', [...FIFTY.slice(0, 49), ''], refused('malformed_space_id')],
    ['fifty-one distinct entries are scope_too_large', [...FIFTY, 'n47'], refused('scope_too_large')],
    ['fifty-one entries of one Space are scope_too_large: the cap counts entries before deduplication', repeat('s1', 51), refused('scope_too_large')],
    ['fifty-one entries of three Spaces are scope_too_large', cycle(51), refused('scope_too_large')],
    ['sixty entries of three Spaces are scope_too_large', cycle(60), refused('scope_too_large')],
    ['fifty-one entries, the last empty, are scope_too_large: the length is read before the entries', [...FIFTY, ''], refused('scope_too_large')],
    ['fifty-one entries, the first empty, are scope_too_large: the length is read before the entries', ['', ...FIFTY], refused('scope_too_large')],
    ['sixty entries, one of them empty, are scope_too_large: the length is read before the entries', [...cycle(30), '', ...cycle(29)], refused('scope_too_large')],
];

/** Worlds whose rows answer each its own way, so that a list's refusal is seen to come before every one of them. */
const ANY_ROWS: ReadonlyArray<readonly [label: string, world: World]> = [
    ['a member of s1, s2 and s3', MEMBER],
    ['no project row', { project: null }],
    ['a suspended project', { ...MEMBER, project: project({ status: 'suspended' }) }],
    ['a member of none', OUTSIDER],
    ['the owner, every Space gone', { project: project({ subjectIsOwner: true }) }],
];

type Case = readonly [name: string, request: SpaceReadRequest, world: World, answer: SpaceReadDecision];

const CASES: ReadonlyArray<readonly [group: string, cases: readonly Case[]]> = [
    ['the list', [
        ['fifty distinct entries, a member of s1, s2 and s3: not_a_member, naming the forty-seven others in the order sent', asReader(FIFTY), MEMBER,
            refused('not_a_member', ...UNHELD.slice(0, 47))],
        ['fifty distinct entries, a member of s1 alone: not_a_member, naming the forty-nine others in the order sent', asReader(FIFTY),
            { ...MEMBER, held: ['s1'] }, refused('not_a_member', ...FIFTY.slice(1))],
        ['fifty distinct entries, a member of none: not_a_member, naming all fifty', asReader(FIFTY), OUTSIDER, refused('not_a_member', ...FIFTY)],
        ['fifty distinct entries, the owner: space_not_found, naming the forty-seven with no live row', asReader(FIFTY), OWNER,
            refused('space_not_found', ...UNHELD.slice(0, 47))],
        ['fifty distinct entries, the owner, s2 and s3 gone too: space_not_found, naming the forty-nine in the order sent', asReader(FIFTY),
            { ...OWNER, spaces: { s1: 'settled' } }, refused('space_not_found', ...FIFTY.slice(1))],
        ['fifty distinct entries, no project row: project_not_found', asReader(FIFTY), { project: null }, refused('project_not_found')],
        ['fifty distinct entries, a suspended project, to its owner: project_not_active', asReader(FIFTY),
            { ...OUTSIDER, project: project({ status: 'suspended', subjectIsOwner: true }) }, refused('project_not_active')],
        ['fifty entries of one Space, a member of it: admitted in it once', asReader(repeat('s1', 50)), MEMBER, admitted('s1')],
        ['fifty entries of one Space, a member of none: not_a_member, naming it once', asReader(repeat('s1', 50)), OUTSIDER, refused('not_a_member', 's1')],
    ]],
    ['the project', [
        ['no project row, absent or tombstoned: project_not_found, before anything of the reader', asReader(['s1', 's2']), { project: null },
            refused('project_not_found')],
        ['an inactive project, to a member: project_not_active', asReader(['s1']), { ...MEMBER, project: project({ status: 'inactive' }) },
            refused('project_not_active')],
        ['a suspended project, to a member: project_not_active', asReader(['s1', 's2']), { ...MEMBER, project: project({ status: 'suspended' }) },
            refused('project_not_active')],
        ['a suspended project, to its owner: project_not_active', asReader(['s1']), { ...OUTSIDER, project: project({ status: 'suspended', subjectIsOwner: true }) },
            refused('project_not_active')],
        ['an inactive project, to an administrator: project_not_active', asReader(['s2', 's1']),
            { ...OUTSIDER, project: project({ status: 'inactive', subjectIsAdministrator: true }) }, refused('project_not_active')],
        ['an inactive project, to a member of none: not_a_member, membership answered before the status', asReader(['s2', 's1']),
            { ...OUTSIDER, project: project({ status: 'inactive' }) }, refused('not_a_member', 's2', 's1')],
        ['a suspended project, to a member of one of two: not_a_member, naming the other, before the status', asReader(['s1', 's2']),
            { ...MEMBER, held: ['s1'], project: project({ status: 'suspended' }) }, refused('not_a_member', 's2')],
        ['a suspended project, to its owner, the Space gone: project_not_active, the status answered before existence', asReader(['s1']),
            { project: project({ status: 'suspended', subjectIsOwner: true }) }, refused('project_not_active')],
        ['an inactive project, to a member of a Space gone: project_not_active, the status answered before existence', asReader(['s4']),
            { ...MEMBER, held: ['s4'], project: project({ status: 'inactive' }) }, refused('project_not_active')],
        ['a suspended project, to a member of two Spaces, one gone: project_not_active, the status answered before existence', asReader(['s1', 's4']),
            { ...MEMBER, held: ['s1', 's4'], project: project({ status: 'suspended' }) }, refused('project_not_active')],
        ['an inactive project, to a member of none, every Space gone: not_a_member, naming each, before the status and existence', asReader(['s4', 's5']),
            { ...OUTSIDER, project: project({ status: 'inactive' }) }, refused('not_a_member', 's4', 's5')],
        ['an inactive project, to a member of none, every Space gone, one asked twice: not_a_member, naming each once, in the order asked',
            asReader(['s5', 's4', 's5']), { ...OUTSIDER, project: project({ status: 'inactive' }) }, refused('not_a_member', 's5', 's4')],
        ['a suspended project, to a member of none, one of two Spaces gone: not_a_member, naming both', asReader(['s1', 's4']),
            { ...OUTSIDER, project: project({ status: 'suspended' }) }, refused('not_a_member', 's1', 's4')],
        ['a suspended project, to a member of none, the gone one asked twice: not_a_member, naming each once', asReader(['s4', 's1', 's4']),
            { ...OUTSIDER, project: project({ status: 'suspended' }) }, refused('not_a_member', 's4', 's1')],
        ['a suspended project, to a member of none, a Space asked twice: not_a_member, naming each once', asReader(['s1', 's2', 's1']),
            { ...OUTSIDER, project: project({ status: 'suspended' }) }, refused('not_a_member', 's1', 's2')],
        ['an inactive project, to a member of one gone Space, not of another: not_a_member, naming the other', asReader(['s4', 's5']),
            { ...OUTSIDER, held: ['s4'], project: project({ status: 'inactive' }) }, refused('not_a_member', 's5')],
        ['an inactive project, to a member of one gone Space, not of another asked twice: not_a_member, naming it once', asReader(['s5', 's4', 's5']),
            { ...OUTSIDER, held: ['s4'], project: project({ status: 'inactive' }) }, refused('not_a_member', 's5')],
        ['an inactive project, to a member of one of two, the other asked twice: not_a_member, naming it once', asReader(['s2', 's1', 's2']),
            { ...MEMBER, held: ['s1'], project: project({ status: 'inactive' }) }, refused('not_a_member', 's2')],
        ['a suspended project, to a member of s1 and of a gone Space, not of s2: not_a_member, naming s2 alone', asReader(['s1', 's2', 's4']),
            { ...MEMBER, held: ['s1', 's4'], project: project({ status: 'suspended' }) }, refused('not_a_member', 's2')],
        ['a suspended project, to a member of s1 and of a gone Space asked twice, not of s2: not_a_member, naming s2 alone', asReader(['s4', 's2', 's1', 's4']),
            { ...MEMBER, held: ['s1', 's4'], project: project({ status: 'suspended' }) }, refused('not_a_member', 's2')],
    ]],
    ['the reader', [
        ['a member of both Spaces asked: admitted in the order asked', asReader(['s1', 's2']), MEMBER, admitted('s1', 's2')],
        ['a member of both, asked the other way: admitted in that order, the first Space the primary one', asReader(['s2', 's1']), MEMBER, admitted('s2', 's1')],
        ['a Space asked twice: admitted once, at its first place', asReader(['s1', 's2', 's1']), MEMBER, admitted('s1', 's2')],
        ['a Space asked twice before another: admitted once, at its first place', asReader(['s2', 's2', 's1']), MEMBER, admitted('s2', 's1')],
        ['three Spaces in five entries: admitted each once, in the order each was first asked', asReader(['s3', 's1', 's3', 's2', 's1']), MEMBER,
            admitted('s3', 's1', 's2')],
        ['a member of one of two Spaces: not_a_member, naming the other alone', asReader(['s1', 's2']), { ...MEMBER, held: ['s1'] }, refused('not_a_member', 's2')],
        ['a member of the first and the last of three: not_a_member, naming the middle one alone', asReader(['s1', 's2', 's3']), { ...MEMBER, held: ['s1', 's3'] },
            refused('not_a_member', 's2')],
        ['a member of one of three in five entries: not_a_member, naming the two others once each, in the order asked', asReader(['s3', 's1', 's3', 's2', 's1']),
            { ...MEMBER, held: ['s1'] }, refused('not_a_member', 's3', 's2')],
        ['a member of none: not_a_member, naming every Space asked, in the order asked', asReader(['s2', 's1']), OUTSIDER, refused('not_a_member', 's2', 's1')],
        ['a member of none, a Space asked twice: not_a_member, naming each Space once, in the order asked', asReader(['s2', 's1', 's2']), OUTSIDER,
            refused('not_a_member', 's2', 's1')],
        ['the owner, a member of none: admitted, ownership reading in every Space', asReader(['s1', 's2']), OWNER, admitted('s1', 's2')],
        ['an administrator, a member of none: admitted, the grant reading in every Space', asReader(['s2', 's1']), ADMINISTRATOR, admitted('s2', 's1')],
        ['the owner who also administers: admitted', asReader(['s3', 's1', 's3']), { ...OUTSIDER, project: project({ subjectIsOwner: true, subjectIsAdministrator: true }) },
            admitted('s3', 's1')],
        ['an administrator who is a member of one Space: admitted in it and in the other', asReader(['s1', 's2']),
            { ...MEMBER, held: ['s1'], project: project({ subjectIsAdministrator: true }) }, admitted('s1', 's2')],
    ]],
    ['the Spaces', [
        ['a Space with no live row, absent or tombstoned, to the owner: space_not_found, naming it', asReader(['s1']), { project: project({ subjectIsOwner: true }) },
            refused('space_not_found', 's1')],
        ['both Spaces asked gone, to the owner: space_not_found, naming both in the order asked', asReader(['s1', 's2']), { project: project({ subjectIsOwner: true }) },
            refused('space_not_found', 's1', 's2')],
        ['a Space gone beside one there, to the owner: space_not_found, naming the gone one alone', asReader(['s1', 's4']), OWNER, refused('space_not_found', 's4')],
        ['two of three Spaces gone, in five entries, to an administrator: space_not_found, naming the two once each, in the order asked',
            asReader(['s3', 's1', 's3', 's2', 's1']), { ...ADMINISTRATOR, spaces: { s2: 'settled' } }, refused('space_not_found', 's3', 's1')],
        ['a member of a Space with no live row: space_not_found, membership answered first', asReader(['s4']), { ...MEMBER, held: ['s4'] },
            refused('space_not_found', 's4')],
        ['a member of a Space there and of one gone: space_not_found, naming the gone one', asReader(['s1', 's4']), { ...MEMBER, held: ['s1', 's4'] },
            refused('space_not_found', 's4')],
        ['a member of none, the Space gone: not_a_member, so that a reader who may not read there never learns whether it exists', asReader(['s4']), OUTSIDER,
            refused('not_a_member', 's4')],
        ['a member of a Space there, not of one gone: not_a_member, naming the gone one', asReader(['s1', 's4']), { ...MEMBER, held: ['s1'] },
            refused('not_a_member', 's4')],
        ['a member of a Space gone, not of one there: not_a_member, naming the one there', asReader(['s4', 's1']), { ...OUTSIDER, held: ['s4'] },
            refused('not_a_member', 's1')],
        ['a member of one gone Space, not of another gone: not_a_member, naming the other', asReader(['s4', 's5']), { ...OUTSIDER, held: ['s4'] },
            refused('not_a_member', 's5')],
        ['a member of one gone Space, not of another asked twice: not_a_member, naming it once', asReader(['s5', 's4', 's5']), { ...OUTSIDER, held: ['s4'] },
            refused('not_a_member', 's5')],
        ['a member of none, every Space gone, one asked twice: not_a_member, naming each once', asReader(['s4', 's5', 's4']), OUTSIDER,
            refused('not_a_member', 's4', 's5')],
        ['a member of none, a Space there asked twice beside one gone: not_a_member, naming each once', asReader(['s1', 's4', 's1']), OUTSIDER,
            refused('not_a_member', 's1', 's4')],
        ['a member of s1 and of a gone Space, not of s2, in four entries: not_a_member, naming s2 alone', asReader(['s2', 's4', 's1', 's2']),
            { ...MEMBER, held: ['s1', 's4'] }, refused('not_a_member', 's2')],
        ['a member of two gone Spaces, one asked twice: space_not_found, naming each once', asReader(['s5', 's4', 's5']), { ...OUTSIDER, held: ['s4', 's5'] },
            refused('space_not_found', 's5', 's4')],
        ['a member of s1 and of a gone Space asked twice: space_not_found, naming it once', asReader(['s4', 's1', 's4']), { ...MEMBER, held: ['s1', 's4'] },
            refused('space_not_found', 's4')],
        ['every Space gone, one asked twice, to the owner: space_not_found, naming each once', asReader(['s4', 's5', 's4']), OWNER,
            refused('space_not_found', 's4', 's5')],
    ]],
    ["what the request's gate does not read", [
        ['a Space mid-rekey beside a settled one: admitted, the gate open through a rekey', asReader(['s1', 's2']),
            { ...MEMBER, spaces: { s1: 'rekeying', s2: 'settled' } }, admitted('s1', 's2')],
        ['a Space whose access rotation is pending: admitted, the gate open through a rotation', asReader(['s1']), { ...MEMBER, spaces: { s1: 'rotating' } },
            admitted('s1')],
        ['a Space mid-rotation beside one gone, to the owner: space_not_found, naming the gone one alone', asReader(['s4', 's1']),
            { ...OWNER, spaces: { s1: 'rotating' } }, refused('space_not_found', 's4')],
        ['another incarnation of the project: admitted, the gate handed none to compare', asReader(['s1']),
            { ...MEMBER, project: project({ incarnationId: ANOTHER_INCARNATION }) }, admitted('s1')],
    ]],
    // @lesson -- red with a read gate that admits a key in its write cone alone (spaceRead.ts, decide: `readSpaceIds` unread), in its
    // read cone alone, in any Space, or whatever its project: a Space of the read cone alone refused, or one of the write cone; one of
    // neither admitted; or another project's Space admitted under an id its cones name.
    ["@lesson a key's two cones", [
        ['a Space of its write cone: admitted', asKey(['s1'], ['s1'], ['r1']), CONES, admitted('s1')],
        ['a Space of its read cone alone: admitted', asKey(['r1'], ['s1'], ['r1']), CONES, admitted('r1')],
        ['a Space of both cones: admitted', asKey(['s1'], ['s1'], ['s1']), CONES, admitted('s1')],
        ['a Space of each cone, the first asked twice: admitted once each, in the order asked', asKey(['r1', 's1', 'r1'], ['s1'], ['r1']), CONES,
            admitted('r1', 's1')],
        ['a Space of neither cone beside one of each: not_a_member, naming it alone', asKey(['s1', 'x1', 'r1'], ['s1'], ['r1']), CONES, refused('not_a_member', 'x1')],
        ['a key of no read cone, in its Space: admitted', asKey(['s1'], ['s1']), CONES, admitted('s1')],
        ['a key of no read cone, in another Space: not_a_member', asKey(['r1'], ['s1']), CONES, refused('not_a_member', 'r1')],
        ['a key of another project whose cones name the same ids: not_a_member, naming every Space', asKey(['s1', 'r1'], ['s1'], ['r1'], 'prj_other'), CONES,
            refused('not_a_member', 's1', 'r1')],
        ['a Space of neither cone, gone, in a suspended project: not_a_member, before the status and existence', asKey(['x2'], ['s1'], ['r1']),
            { ...CONES, project: project({ status: 'suspended' }) }, refused('not_a_member', 'x2')],
        ['a Space of its write cone gone: space_not_found', asKey(['s1'], ['s1'], ['r1']), { project: project(), spaces: { r1: 'settled' } },
            refused('space_not_found', 's1')],
        ['a Space of its read cone gone, beside one of its write cone: space_not_found, naming it alone', asKey(['s1', 'r1'], ['s1'], ['r1']),
            { project: project(), spaces: { s1: 'settled' } }, refused('space_not_found', 'r1')],
        ['no project row: project_not_found', asKey(['s1'], ['s1'], ['r1']), { project: null }, refused('project_not_found')],
        ['an inactive project: project_not_active', asKey(['s1'], ['s1']), { ...CONES, project: project({ status: 'inactive' }) }, refused('project_not_active')],
        ['a suspended project, the Space of its read cone gone: project_not_active, the status answered before existence', asKey(['r1'], ['s1'], ['r1']),
            { project: project({ status: 'suspended' }) }, refused('project_not_active')],
        ['a Space of its write cone mid-rekey and one of its read cone mid-rotation: admitted', asKey(['r1', 's1'], ['s1'], ['r1']),
            { project: project(), spaces: { s1: 'rekeying', r1: 'rotating' } }, admitted('r1', 's1')],
        ['another incarnation of the project: admitted', asKey(['s1'], ['s1'], ['r1']), { ...CONES, project: project({ incarnationId: ANOTHER_INCARNATION }) },
            admitted('s1')],
    ]],
];

/** Every case, each refused list once on each world of ANY_ROWS. */
const ALL: readonly Case[] = [
    ...LISTS.flatMap(([name, spaceIds, answer]) => ANY_ROWS.map(([label, world]): Case => [`${name}, ${label}`, asReader(spaceIds), world, answer])),
    ...CASES.flatMap(([, cases]) => cases),
];

// ------------------------------------------------------------------------------- the controls: deliberately wrong gates

type Gate = (facts: SpaceReadFacts, request: SpaceReadRequest) => SpaceReadDecision;

const idsOf = (spaces: readonly SpaceReadSpaceFacts[]): string[] => spaces.map((s) => s.spaceId);
const withSpaces = (f: SpaceReadFacts, edit: (s: SpaceReadSpaceFacts, all: readonly SpaceReadSpaceFacts[]) => SpaceReadSpaceFacts): SpaceReadFacts =>
    (f.project === null ? f : { ...f, spaces: f.spaces.map((s) => edit(s, f.spaces)) });
const withProject = (f: SpaceReadFacts, patch: Partial<ProjectFacts>): SpaceReadFacts => (f.project === null ? f : { ...f, project: { ...f.project, ...patch } });
const withKey = (r: SpaceReadRequest, patch: Partial<ApiKeyCaller>): SpaceReadRequest => (r.caller.kind === 'api_key' ? { ...r, caller: { ...r.caller, ...patch } } : r);

/** A refusal of a reason the gate's closed set does not hold, as a gate that read more than the request's rule would answer. */
const refusedOff = (reason: string, ...spaceIds: string[]): SpaceReadDecision => refused(reason as SpaceReadRefusal, ...spaceIds);

/** One per check of the request's gate and per order between two checks, and one per thing it does not read. */
const CONTROLS: ReadonlyArray<readonly [name: string, gate: Gate]> = [
    // The list.
    ['an empty scope admitted', (f, r) => (r.spaceIds.length === 0 ? admitted() : decideRequestRead(f, r))],
    ['an empty entry dropped rather than refused', (f, r) => (r.spaceIds.includes('')
        ? decideRequestRead(f.project === null ? f : { ...f, spaces: f.spaces.filter((s) => s.spaceId !== '') }, { ...r, spaceIds: r.spaceIds.filter((s) => s !== '') })
        : decideRequestRead(f, r))],
    ['the cap counted after deduplication', (f, r) => decideRequestRead(f, r.spaceIds.length > 50 ? { ...r, spaceIds: dedupe(r.spaceIds) } : r)],
    ['the duplicates kept in the admitted scope', (f, r) => {
        const d = decideRequestRead(f, r);
        return d.admitted ? admitted(...r.spaceIds) : d;
    }],
    // The project.
    ['an absent or tombstoned project admitted', (f, r) => {
        const d = decideRequestRead(f, r);
        return !d.admitted && d.reason === 'project_not_found' ? admitted(...dedupe(r.spaceIds)) : d;
    }],
    ['the status not read', (f, r) => decideRequestRead(withProject(f, { status: 'active' }), r)],
    // The reader.
    ['membership not read', (f, r) => decideRequestRead(withSpaces(f, (s) => ({ ...s, subjectIsMember: true })), r)],
    ['membership in one requested Space taken for all of them', (f, r) =>
        decideRequestRead(withSpaces(f, (s, all) => ({ ...s, subjectIsMember: all.some((x) => x.subjectIsMember) })), r)],
    ['the owner not let through', (f, r) => decideRequestRead(withProject(f, { subjectIsOwner: false }), r)],
    ['the administrators not let through', (f, r) => decideRequestRead(withProject(f, { subjectIsAdministrator: false }), r)],
    ['an API key held to membership, as a subject with no grant', (f, r) => {
        const d = decideRequestRead(f, r);
        if (r.caller.kind !== 'api_key' || f.project === null) return d;
        const outside = f.spaces.filter((s) => !s.subjectIsMember);
        return outside.length > 0 ? refused('not_a_member', ...idsOf(outside)) : d;
    }],
    ["a key's read cone not read", (f, r) => decideRequestRead(f, withKey(r, { readSpaceIds: [] }))],
    ["a key's write cone not read", (f, r) => decideRequestRead(f, withKey(r, { spaceIds: [] }))],
    ["a key's project not read", (f, r) => decideRequestRead(f, withKey(r, { projectId: r.projectId }))],
    // The Spaces.
    ['an absent Space admitted', (f, r) => decideRequestRead(withSpaces(f, (s) => ({ ...s, live: true })), r)],
    // The order.
    ['existence answered before membership', (f, r) => {
        const d = decideRequestRead(f, r);
        if (d.admitted || d.reason !== 'not_a_member' || f.project === null) return d;
        const absent = f.spaces.filter((s) => !s.live);
        return absent.length > 0 ? refused('space_not_found', ...idsOf(absent)) : d;
    }],
    ['the status answered before membership', (f, r) => {
        const d = decideRequestRead(f, r);
        return !d.admitted && d.reason === 'not_a_member' && f.project !== null && f.project.status !== 'active' ? refused('project_not_active') : d;
    }],
    ['existence answered before the status', (f, r) => {
        const d = decideRequestRead(f, r);
        if (d.admitted || d.reason !== 'project_not_active' || f.project === null) return d;
        const absent = f.spaces.filter((s) => !s.live);
        return absent.length > 0 ? refused('space_not_found', ...idsOf(absent)) : d;
    }],
    // What the request's gate does not read, each alone: a gate that read it refuses with a reason of none of the gate's own.
    ['another incarnation refused', (f, r) => {
        const d = decideRequestRead(f, r);
        return d.admitted && f.project !== null && f.project.incarnationId !== INCARNATION ? refusedOff('project_replaced') : d;
    }],
    ['an API key refused', (f, r) => (r.caller.kind === 'api_key' ? refusedOff('not_a_subject') : decideRequestRead(f, r))],
];

// ------------------------------------------------------------------------------- the assertions

for (const [name, spaceIds, answer] of LISTS) {
    test(`the list, whatever the rows: ${name}`, () => {
        const request = asReader(spaceIds);
        for (const [label, world] of ANY_ROWS) assert.deepEqual(decideRequestRead(factsOf(world, request), request), answer, label);
    });
}

for (const [group, cases] of CASES) {
    for (const [name, request, world, answer] of cases) {
        test(`${group}: ${name}`, () => {
            assert.deepEqual(decideRequestRead(factsOf(world, request), request), answer);
        });
    }
}

test("the cases hold every answer the request's gate gives a subject and a key given every operation, and no other", () => {
    const answers = new Set(ALL.map(([, , , answer]) => (answer.admitted ? 'admitted' : answer.reason)));
    assert.deepEqual([...answers].sort(),
        ['admitted', 'malformed_space_id', 'no_scope', 'not_a_member', 'project_not_active', 'project_not_found', 'scope_too_large', 'space_not_found']);
});

test('the controls: every deliberately wrong gate run over the same cases is refuted by some case', (t) => {
    const refutations = CONTROLS.map(([name, gate]): readonly [string, number] => [name, ALL.filter(([, request, world, answer]) => {
        try {
            return !isDeepStrictEqual(gate(factsOf(world, request), request), answer);
        } catch {
            return true;
        }
    }).length]);
    for (const [name, n] of refutations) assert.ok(n > 0, name);
    t.diagnostic(refutations.map(([name, n]) => `${name}: ${n}`).join('; '));
});
