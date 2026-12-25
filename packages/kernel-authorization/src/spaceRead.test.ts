// The request's read gate: the scope's normalization, one test per refusal, the order that decides what a refused caller learns, what
// the gate does not read, and the facts held to the request they were read for. spaceReadRequest.test.ts beside this one holds the gate
// case by case, the answer of each written beside it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    KEY_OPERATIONS, MAX_READ_SCOPE_SPACES, ReadFactsOfAnotherRequest, SPACE_READ_REFUSALS, decideRequestRead, keyCallerOf, keyMayDo,
    normalizeReadScope, type ApiKeyCaller, type KeyOperation, type SpaceReadDecision, type SpaceReadFacts, type SpaceReadRequest,
    type SpaceReadSpaceFacts,
} from './spaceRead.ts';

const PROJECT = 'prj_reads';
const INCARNATION = '00000000-0000-4000-8000-000000000001';
const SUBJECT = 'subject-a';

type ProjectFacts = Exclude<SpaceReadFacts['project'], null>;

/** An active project the subject neither owns nor administers. Each test breaks one fact. */
const project = (patch: Partial<ProjectFacts> = {}): ProjectFacts => ({
    status: 'active', incarnationId: INCARNATION, subjectIsOwner: false, subjectIsAdministrator: false, ...patch,
});

/** A live Space the subject is a member of. */
const space = (spaceId: string, patch: Partial<SpaceReadSpaceFacts> = {}): SpaceReadSpaceFacts => ({ spaceId, subjectIsMember: true, live: true, ...patch });

const facts = (spaces: SpaceReadSpaceFacts[], p: ProjectFacts | null = project(), subject: string | null = SUBJECT): SpaceReadFacts =>
    p === null ? { projectId: PROJECT, subject, project: null } : { projectId: PROJECT, subject, project: p, spaces };

const asSubject = (spaceIds: string[]): SpaceReadRequest => ({ projectId: PROJECT, caller: { kind: 'subject', subject: SUBJECT }, spaceIds });
/** A key of the project bound to `keySpaces`, given every operation, reading `spaceIds` for a search. */
const asKey = (spaceIds: string[], keySpaces: string[] = ['s1']): SpaceReadRequest => ({
    projectId: PROJECT, caller: { kind: 'api_key', projectId: PROJECT, spaceIds: keySpaces, readSpaceIds: [], operations: KEY_OPERATIONS }, spaceIds, operation: 'search',
});

const admitted = (...clusterIds: string[]): SpaceReadDecision => ({ admitted: true, scope: { projectId: PROJECT, clusterIds } });
const refused = (reason: string, spaceIds?: string[]) => (spaceIds === undefined ? { admitted: false, reason } : { admitted: false, reason, spaceIds });

// ------------------------------------------------------------------------------------------------- the scope

test('the scope: deduplicated in its order, the first occurrence kept, so the first Space stays the primary one', () => {
    assert.deepEqual(normalizeReadScope(['b', 'a', 'b', 'c', 'a']), { ok: true, spaceIds: ['b', 'a', 'c'] });
    assert.deepEqual(normalizeReadScope(['only']), { ok: true, spaceIds: ['only'] });
});

test('the scope: not a list, or an empty one, is no_scope', () => {
    for (const requested of [[], undefined, null, 'a', { 0: 'a', length: 1 }, new Set(['a'])]) {
        assert.deepEqual(normalizeReadScope(requested), { ok: false, reason: 'no_scope' }, String(requested));
    }
});

test('the scope: at most 50 entries, counted before deduplication', () => {
    const fifty = Array.from({ length: MAX_READ_SCOPE_SPACES }, (_, i) => `s${i}`);
    assert.equal(MAX_READ_SCOPE_SPACES, 50);
    assert.equal(normalizeReadScope(fifty).ok, true);
    assert.deepEqual(normalizeReadScope([...fifty, 's51']), { ok: false, reason: 'scope_too_large' });
    // Fifty-one entries that deduplicate to one are refused all the same.
    assert.deepEqual(normalizeReadScope(Array.from({ length: 51 }, () => 'same')), { ok: false, reason: 'scope_too_large' });
    // The length is read before the entries: a malformed entry past the cap is the cap.
    assert.deepEqual(normalizeReadScope([...fifty, '']), { ok: false, reason: 'scope_too_large' });
});

test('the scope: an entry that is not a string, is empty, or has white space around it is malformed, never trimmed', () => {
    for (const entry of ['', ' a', 'a ', '\ta', 'a\n', 1, null, undefined, ['a'], { id: 'a' }]) {
        assert.deepEqual(normalizeReadScope(['ok', entry]), { ok: false, reason: 'malformed_space_id' }, JSON.stringify(entry));
    }
    // A hole in a sparse list is read as undefined, as for...of reads it: malformed, never skipped.
    assert.deepEqual(normalizeReadScope([, 'a']), { ok: false, reason: 'malformed_space_id' });
    // White space inside an entry is no concern of the scope's: no Space has such an id, and it is simply not found.
    assert.deepEqual(normalizeReadScope(['a b']), { ok: true, spaceIds: ['a b'] });
});

test("the scope: white space is String.prototype.trim()'s, every code point of it", () => {
    let count = 0;
    for (let cp = 0; cp <= 0x10ffff; cp++) {
        if (cp >= 0xd800 && cp <= 0xdfff) continue;
        const c = String.fromCodePoint(cp);
        if (c.trim() !== '') continue;
        count += 1;
        for (const entry of [`${c}a`, `a${c}`, c]) {
            assert.deepEqual(normalizeReadScope([entry]), { ok: false, reason: 'malformed_space_id' }, `U+${cp.toString(16)}`);
        }
        assert.equal(normalizeReadScope([`a${c}b`]).ok, true, `U+${cp.toString(16)} inside`);
    }
    // The engine's class, read off it rather than listed: 25 code points in Node 24's V8.
    assert.equal(count, 25);
});

test('the scope is normalized again by the gate, so a caller that skipped normalizeReadScope meets its refusals', () => {
    const f = facts([space('s1')]);
    assert.deepEqual(decideRequestRead(f, asSubject([])), refused('no_scope'));
    assert.deepEqual(decideRequestRead(f, asSubject([' s1'])), refused('malformed_space_id'));
    assert.deepEqual(decideRequestRead(f, asSubject(Array.from({ length: 51 }, () => 's1'))), refused('scope_too_large'));
    // A duplicate is folded before the facts are matched: facts of one Space answer a scope that names it twice.
    assert.deepEqual(decideRequestRead(f, asSubject(['s1', 's1'])), admitted('s1'));
});

// ------------------------------------------------------------------------------------------------- admission

test('a member of every requested Space reads in all of them, in the order asked', () => {
    const f = facts([space('s2'), space('s1')]);
    assert.deepEqual(decideRequestRead(f, asSubject(['s2', 's1'])), admitted('s2', 's1'));
});

test('the owner and an administrator read without a membership row', () => {
    for (const p of [project({ subjectIsOwner: true }), project({ subjectIsAdministrator: true })]) {
        const f = facts([space('s1', { subjectIsMember: false }), space('s2', { subjectIsMember: false })], p);
        assert.deepEqual(decideRequestRead(f, asSubject(['s1', 's2'])), admitted('s1', 's2'));
    }
});

test('an API key reads in its own Space, with no membership and no grant', () => {
    const f = facts([space('s1', { subjectIsMember: false })], project(), null);
    assert.deepEqual(decideRequestRead(f, asKey(['s1'])), admitted('s1'));
});

test('the admitted scope is frozen: a step that holds it cannot widen it', () => {
    const decision = decideRequestRead(facts([space('s1')]), asSubject(['s1']));
    assert.equal(decision.admitted, true);
    if (!decision.admitted) return;
    assert.ok(Object.isFrozen(decision) && Object.isFrozen(decision.scope) && Object.isFrozen(decision.scope.clusterIds));
    assert.throws(() => { (decision.scope.clusterIds as string[]).push('s2'); }, TypeError);
});

// ------------------------------------------------------------------------------------------------- the refusals

test('refusal: project_not_found when the project is absent or tombstoned', () => {
    assert.deepEqual(decideRequestRead(facts([], null), asSubject(['s1'])), refused('project_not_found'));
});

test('refusal: not_a_member names every requested Space the subject holds no live membership in', () => {
    const f = facts([space('s1'), space('s2', { subjectIsMember: false }), space('s3', { subjectIsMember: false })]);
    assert.deepEqual(decideRequestRead(f, asSubject(['s1', 's2', 's3'])), refused('not_a_member', ['s2', 's3']));
});

test('refusal: membership in one of the requested Spaces is not membership in all of them', () => {
    const f = facts([space('s1'), space('s2', { subjectIsMember: false })]);
    assert.equal(decideRequestRead(f, asSubject(['s1', 's2'])).admitted, false);
});

test('refusal: an API key asking for a Space that is not its own is not_a_member, with that Space named', () => {
    const f = facts([space('s1', { subjectIsMember: false }), space('s2', { subjectIsMember: false })], project(), null);
    assert.deepEqual(decideRequestRead(f, asKey(['s1', 's2'])), refused('not_a_member', ['s2']));
    // No grant makes a key an administrator: the facts of a key carry none, and an owner's would change nothing.
    const owned = facts([space('s2', { subjectIsMember: false })], project({ subjectIsOwner: true, subjectIsAdministrator: true }), null);
    assert.deepEqual(decideRequestRead(owned, asKey(['s2'])), refused('not_a_member', ['s2']));
});

test('refusal: project_not_active for an inactive or suspended project', () => {
    for (const status of ['inactive', 'suspended']) {
        const f = facts([space('s1')], project({ status }));
        assert.deepEqual(decideRequestRead(f, asSubject(['s1'])), refused('project_not_active'), status);
    }
});

test('refusal: space_not_found names every requested Space that is absent or tombstoned', () => {
    const f = facts([space('s1', { live: false }), space('s2'), space('s3', { live: false })], project({ subjectIsAdministrator: true }));
    assert.deepEqual(decideRequestRead(f, asSubject(['s1', 's2', 's3'])), refused('space_not_found', ['s1', 's3']));
});

// ------------------------------------------------------------------------------------------------- the order

test("refusal: an API key reads only in a request for its own project -- a key of another project asking a Space of the same id is not_a_member", () => {
    // A Space's id is its project's: every workspace has a 'default'. A key's project is its row's, never the request's, so a key
    // bound to (prj_other, s1) reads nothing in PROJECT's s1.
    const f = facts([space('s1', { subjectIsMember: false }), space('s2', { subjectIsMember: false })], project(), null);
    const foreign = (spaceIds: string[]): SpaceReadRequest => ({
        projectId: PROJECT, caller: { kind: 'api_key', projectId: 'prj_other', spaceIds: ['s1', 's2'], readSpaceIds: [], operations: KEY_OPERATIONS }, spaceIds, operation: 'search',
    });
    assert.deepEqual(decideRequestRead(facts([space('s1', { subjectIsMember: false })], project(), null), foreign(['s1'])), refused('not_a_member', ['s1']));
    assert.deepEqual(decideRequestRead(f, foreign(['s1', 's2'])), refused('not_a_member', ['s1', 's2']));
    // The same key in a request for its own project reads its Space.
    const own = asKey(['s1']);
    assert.deepEqual(decideRequestRead(facts([space('s1', { subjectIsMember: false })], project(), null), own), admitted('s1'));
});

// ------------------------------------------------------------------------------------------------- an API key

/** A key of `projectId` writing in `spaceIds` and reading others' rows in `readSpaceIds`, given `operations`. */
const keyOf = (spaceIds: string[], operations: readonly KeyOperation[] = KEY_OPERATIONS, projectId = PROJECT, readSpaceIds: string[] = []): ApiKeyCaller => ({
    kind: 'api_key', projectId, spaceIds, readSpaceIds, operations,
});
/** The facts of a key's read: no subject's, for no subject is read for a key. */
const keyFacts = (spaces: SpaceReadSpaceFacts[], p: ProjectFacts | null = project()) => facts(spaces, p, null);
const outsider = { subjectIsMember: false };

test('an API key reads in each of its Spaces: a read over two of them is admitted, in the order asked', () => {
    const f = keyFacts([space('s1', outsider), space('s2', outsider)]);
    const g = keyFacts([space('s2', outsider), space('s1', outsider)]);
    assert.deepEqual(decideRequestRead(f, { projectId: PROJECT, caller: keyOf(['s1', 's2']), spaceIds: ['s1', 's2'], operation: 'search' }), admitted('s1', 's2'));
    assert.deepEqual(decideRequestRead(g, { projectId: PROJECT, caller: keyOf(['s1', 's2', 's3']), spaceIds: ['s2', 's1'], operation: 'search' }), admitted('s2', 's1'));
});

test('@lesson a key reads in a Space of either cone, its read cone\'s alone too; one in neither is not_a_member, by itself', () => {
    const f = keyFacts([space('s1', outsider), space('r1', outsider), space('s9', outsider)]);
    const reader = keyOf(['s1'], KEY_OPERATIONS, PROJECT, ['r1']);
    assert.deepEqual(decideRequestRead(keyFacts([space('r1', outsider)]), { projectId: PROJECT, caller: reader, spaceIds: ['r1'], operation: 'search' }), admitted('r1'), 'the read cone alone');
    assert.deepEqual(decideRequestRead(keyFacts([space('r1', outsider), space('s1', outsider)]), { projectId: PROJECT, caller: reader, spaceIds: ['r1', 's1'], operation: 'search' }),
        admitted('r1', 's1'), 'both cones, in the order asked');
    assert.deepEqual(decideRequestRead(f, { projectId: PROJECT, caller: reader, spaceIds: ['s1', 'r1', 's9'], operation: 'search' }), refused('not_a_member', ['s9']), 'neither');
    assert.deepEqual(decideRequestRead(keyFacts([space('r1', outsider)]), { projectId: PROJECT, caller: keyOf(['s1'], KEY_OPERATIONS, 'prj_other', ['r1']), spaceIds: ['r1'], operation: 'search' }),
        refused('not_a_member', ['r1']), 'a read cone of another project\'s key');
});

// @lesson -- red with a request in an end user's name given the key's read cone, or one of its app's own given none (keyCallerOf): the gate
// admits her a Space of the read cone alone, or refuses it to the app.
test('@lesson a key\'s caller holds both its cones for its app\'s own request and its write cone alone for one in an end user\'s name: a Space of the read cone admitted to the app and refused to her, not_a_member', () => {
    const key = { projectId: PROJECT, spaceIds: ['s1'], readSpaceIds: ['r1'], operations: KEY_OPERATIONS, appId: 'app_cones' };
    const asked = (inNameOf: 'app' | 'app_end_user', spaceId: string) =>
        decideRequestRead(keyFacts([space(spaceId, outsider)]), { projectId: PROJECT, caller: keyCallerOf(key, inNameOf), spaceIds: [spaceId], operation: 'search' });
    assert.deepEqual(asked('app', 'r1'), admitted('r1'), 'its app\'s own, the read cone');
    assert.deepEqual(asked('app_end_user', 'r1'), refused('not_a_member', ['r1']), 'in her name, the read cone');
    assert.deepEqual([asked('app', 's1'), asked('app_end_user', 's1')], [admitted('s1'), admitted('s1')], 'the write cone, either');
});

test('refusal: a read naming a Space outside the key\'s is not_a_member, of that Space alone, whatever the facts say of a membership', () => {
    // No membership is read for a key; a fact that held one, for a key, would admit nothing either.
    const f = keyFacts([space('s1', outsider), space('s9', { subjectIsMember: true })]);
    assert.deepEqual(decideRequestRead(f, { projectId: PROJECT, caller: keyOf(['s1', 's2']), spaceIds: ['s1', 's9'], operation: 'search' }), refused('not_a_member', ['s9']));
});

test('refusal: another project\'s default is not_a_member to a key whose own Spaces hold a default', () => {
    // Every workspace has a 'default': a key of prj_other bound to its default reads nothing in PROJECT's.
    const f = keyFacts([space('default', outsider)]);
    const request = (caller: ApiKeyCaller): SpaceReadRequest => ({ projectId: PROJECT, caller, spaceIds: ['default'], operation: 'search' });
    assert.deepEqual(decideRequestRead(f, request(keyOf(['default'], KEY_OPERATIONS, 'prj_other'))), refused('not_a_member', ['default']));
    assert.deepEqual(decideRequestRead(f, request(keyOf(['default']))), admitted('default'), 'the control, the key of the project');
});

test('a key without the operation is operation_not_permitted, before anything about the project: not even whether it exists', () => {
    const asked = (operations: readonly KeyOperation[]): SpaceReadRequest => ({ projectId: PROJECT, caller: keyOf(['s1'], operations), spaceIds: ['s1'], operation: 'search' });
    const worlds = [keyFacts([space('s1', outsider)]), keyFacts([], null), keyFacts([space('s1', { ...outsider, live: false })], project({ status: 'suspended' }))];
    for (const f of worlds) {
        for (const operations of [[], ['ingest'], ['ingest', 'chat', 'history']] as KeyOperation[][]) {
            assert.deepEqual(decideRequestRead(f, asked(operations)), refused('operation_not_permitted'), operations.join(','));
        }
    }
    assert.deepEqual(decideRequestRead(worlds[0], asked(['search'])), admitted('s1'), 'the control, the key given search');
    assert.equal(keyMayDo(keyOf(['s1'], ['search']), 'search'), true);
    assert.equal(keyMayDo(keyOf(['s1'], ['ingest']), 'search'), false);
});

test('a key\'s read names its operation, and one that is an operation: either missing is a fault, thrown, and a subject is not asked one', () => {
    const f = keyFacts([space('s1', outsider)]);
    const { operation: _, ...unnamed } = asKey(['s1']);
    assert.throws(() => decideRequestRead(f, unnamed), TypeError);
    assert.throws(() => decideRequestRead(f, { ...asKey(['s1']), operation: 'delete' as KeyOperation }), TypeError);
    assert.throws(() => keyMayDo(keyOf(['s1']), 'issue' as KeyOperation), TypeError);
    assert.deepEqual(decideRequestRead(facts([space('s1')]), asSubject(['s1'])), admitted('s1'));
});

test('a key passes no ownership check: facts read for its holder, who owns and administers the project, are refused for it, thrown', () => {
    const holder = facts([space('s1')], project({ subjectIsOwner: true, subjectIsAdministrator: true }), 'holder');
    assert.throws(() => decideRequestRead(holder, asKey(['s1'])), ReadFactsOfAnotherRequest);
    // The control: the key's own facts, no subject's, admit it in its Space and nowhere else.
    assert.deepEqual(decideRequestRead(keyFacts([space('s1', outsider)], project()), asKey(['s1'])), admitted('s1'));
    assert.deepEqual(decideRequestRead(keyFacts([space('s2', outsider)], project({ subjectIsOwner: false })), asKey(['s2'])), refused('not_a_member', ['s2']));
});

test('the order: a reader that may not read in a Space never learns that it does not exist', () => {
    // Membership is checked before existence: a 404 to a non-member would tell it the Space is missing, a 403 tells it nothing.
    const f = facts([space('ghost', { subjectIsMember: false, live: false })]);
    assert.deepEqual(decideRequestRead(f, asSubject(['ghost'])), refused('not_a_member', ['ghost']));
    const key = facts([space('ghost', { subjectIsMember: false, live: false })], project(), null);
    assert.deepEqual(decideRequestRead(key, asKey(['ghost'])), refused('not_a_member', ['ghost']));
});

test('the order: nor that the project is suspended', () => {
    const suspended = facts([space('s1', { subjectIsMember: false })], project({ status: 'suspended' }));
    assert.deepEqual(decideRequestRead(suspended, asSubject(['s1'])), refused('not_a_member', ['s1']));
});

test('the order: the project is answered first, to anyone, as in decideSpaceWrite', () => {
    assert.deepEqual(decideRequestRead(facts([], null), asSubject(['s1'])), refused('project_not_found'));
});

test('the order: a suspended project is answered before an absent Space, to a reader that may read there', () => {
    const f = facts([space('s1', { live: false })], project({ status: 'suspended', subjectIsOwner: true }));
    assert.deepEqual(decideRequestRead(f, asSubject(['s1'])), refused('project_not_active'));
});

// ------------------------------------------------------------------------------------------------- what the gate does not read

test("the request's gate reads no incarnation", () => {
    const f = facts([space('s1')], project({ incarnationId: 'another' }));
    assert.deepEqual(decideRequestRead(f, asSubject(['s1'])), admitted('s1'));
});

test('a caller of no known kind is a fault, thrown', () => {
    const odd = { projectId: PROJECT, caller: { kind: 'service', subject: SUBJECT }, spaceIds: ['s1'] } as unknown as SpaceReadRequest;
    assert.throws(() => decideRequestRead(facts([space('s1')], project({ subjectIsOwner: true })), odd), TypeError);
});

// ------------------------------------------------------------------------------------------------- the facts belong to the request

test('facts read for another project, subject or scope are a fault, thrown, never an answer', () => {
    const f = facts([space('s1'), space('s2')]);
    assert.throws(() => decideRequestRead({ ...f, projectId: 'prj_other' }, asSubject(['s1', 's2'])), ReadFactsOfAnotherRequest, 'another project');
    assert.throws(() => decideRequestRead({ ...f, subject: 'subject-b' }, asSubject(['s1', 's2'])), ReadFactsOfAnotherRequest, 'another subject');
    assert.throws(() => decideRequestRead(f, asSubject(['s2', 's1'])), ReadFactsOfAnotherRequest, 'the order');
    assert.throws(() => decideRequestRead(f, asSubject(['s1'])), ReadFactsOfAnotherRequest, 'fewer');
    assert.throws(() => decideRequestRead(f, asSubject(['s1', 's2', 's3'])), ReadFactsOfAnotherRequest, 'more');
    // A subject's facts handed to a key's request, and a key's to a subject's.
    assert.throws(() => decideRequestRead(f, asKey(['s1', 's2'])), ReadFactsOfAnotherRequest, 'a key');
    assert.throws(() => decideRequestRead({ ...f, subject: null }, asSubject(['s1', 's2'])), ReadFactsOfAnotherRequest, 'no subject');
});

test('every refusal is one of the closed set, and each of the set is reached by the gate', () => {
    const reached = new Set<string>();
    const note = (d: SpaceReadDecision) => { if (!d.admitted) reached.add(d.reason); };
    note(decideRequestRead(facts([space('s1')]), asSubject([])));
    note(decideRequestRead(facts([space('s1')]), asSubject(Array.from({ length: 51 }, (_, i) => `s${i}`))));
    note(decideRequestRead(facts([space('s1')]), asSubject([''])));
    note(decideRequestRead(facts([], null), asSubject(['s1'])));
    note(decideRequestRead(keyFacts([space('s1', outsider)]), { projectId: PROJECT, caller: keyOf(['s1'], ['ingest']), spaceIds: ['s1'], operation: 'search' }));
    note(decideRequestRead(facts([space('s1', { subjectIsMember: false })]), asSubject(['s1'])));
    note(decideRequestRead(facts([space('s1')], project({ status: 'suspended' })), asSubject(['s1'])));
    note(decideRequestRead(facts([space('s1', { live: false })]), asSubject(['s1'])));
    assert.deepEqual([...reached].sort(), [...SPACE_READ_REFUSALS].sort());
});

test('no refusal of the closed set is about a deletion: a project\'s deletion is final at once, so the gate is handed none under way', () => {
    // @lesson -- a project's deletion is final at once, so what is gone can only be asked absent, and nothing else of it is left to
    // ask: a refusal of a deletion under way would be decided on a fact no product path writes.
    assert.deepEqual(SPACE_READ_REFUSALS.filter((reason) => /delet/.test(reason)), []);
});

test('a read_only project answers a read that says it calls no model, as an active one does, and refuses one that does not say it: project_not_active, read-only', () => {
    const f = facts([space('s1')], project({ status: 'read_only' }));
    assert.equal(decideRequestRead(f, { ...asSubject(['s1']), callsNoModel: true }).admitted, true);
    for (const request of [asSubject(['s1']), { ...asSubject(['s1']), callsNoModel: false }]) {
        assert.deepEqual(decideRequestRead(f, request), { admitted: false, reason: 'project_not_active', readOnly: true });
    }
    const outside = facts([space('s1', { subjectIsMember: false })], project({ status: 'read_only' }));
    assert.deepEqual(decideRequestRead(outside, { ...asSubject(['s1']), callsNoModel: true }), decideRequestRead(facts([space('s1', { subjectIsMember: false })], project()), asSubject(['s1'])), 'membership first, as ever');
    for (const status of ['inactive', 'suspended', 'another']) {
        assert.deepEqual(decideRequestRead(facts([space('s1')], project({ status })), { ...asSubject(['s1']), callsNoModel: true }), refused('project_not_active'), status);
    }
});
