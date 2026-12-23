// The chain's links (chain.ts) on a caller's double, a person's session and a key: each holds where the double answers as an installation
// does, and breaks by the one condition that names what is wrong -- the surface not served or another one, the certificates unverified, a
// right missing from the credential or one too many, a Space or a profile that is not the one given --, its refusal's next step said.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chain, type ChainCaller, type ChainScope, type Rights } from './chain.ts';
import { brokenOf } from './checks.ts';

const PROJECT = 'prj_000000000000000000000001';
const SPACES = ['space_000000000000000000000001', 'space_000000000000000000000002'];
const EMITTED = { info: { version: '2026-10-25', title: 'TEST' }, paths: { '/v1/spaces': { get: { operationId: 'listSpaces' } } } };
type Answer = { readonly value: unknown; readonly refused: Readonly<Record<string, unknown>> | null };
type Answers = Readonly<Record<string, Answer>>;
const given = (value: unknown): Answer => ({ value, refused: null });
const refusal: Answer = { value: null, refused: { code: 'unauthorized', nextStep: 'Sign in again (createSession).' } };

const SESSION: Rights = { kind: 'session', subject: 'TEST-owner', sessionUse: 'data' };
const KEY: Rights = {
    kind: 'api_key', keyId: 'key_000000000000000000000001', appId: 'app_000000000000000000000001', projectId: PROJECT, spaces: [SPACES[0] as string], readSpaces: SPACES,
    operations: ['search', 'getJob'], clear: 'on_request', readClear: 'forbidden', families: { PERSON: { exit: 'on_request' } }, release: { PERSON: 'forbidden' },
};
const PROFILE = { projectId: PROJECT, role: 'owner', masking: { version: 2, off: ['amount', 'email'] } };
const project = { projectId: PROJECT, spaceIds: SPACES, role: 'owner', masking: { version: 2, off: ['email', 'amount'] } };
const answersOf = (rights: Rights): Answers => ({
    getSurface: given({ paths: EMITTED.paths, info: { title: 'TEST', version: '2026-10-25' } }), getMaskerCertificates: given({ certificates: [{ TEST: 1 }] }),
    getCurrentCredential: given({ ...rights, bound: true }), listProjects: given({ data: [{ projectId: 'prj_9' }, PROFILE] }), listSpaces: given({ data: SPACES.map((spaceId) => ({ spaceId })) }),
});

const caller = (answers: Answers): ChainCaller => ({
    call: async (operation) => answers[operation] ?? { value: null, refused: { code: 'not_found' } }, certificates: async () => answers.getMaskerCertificates as Answer,
});
/** The links broken, by the conditions of each that did not hold. */
async function broken(rights: Rights, over: Answers = {}, scope: Partial<ChainScope> = {}): Promise<Readonly<Record<string, readonly string[]>>> {
    const checks = await chain(caller({ ...answersOf(rights), ...over }), { rights, surface: EMITTED, project, ...scope });
    return Object.fromEntries(checks.filter((c) => !c.ok).map((c) => [c.what, brokenOf(c)]));
}

const SERVES = 'the core answers and serves its surface';
const VERIFIED = "the masker's certificates verified by the caller's anchor";
const CREDENTIAL = 'the credential is live, with the rights it was given and no other';
const READS = "the project's Spaces, those it may read and no other";
const PROJECTS = "the project is the caller's, with her role, its masking profile as it was left";
const SAME = 'the server serves the surface the client was emitted from, document for document';

test("every link holds where the installation answers as it should: a session's before and after she has a project, and a key's, whose project's profile no operation shows it", async () => {
    for (const [rights, scope, links] of [[SESSION, { project: undefined }, 4], [SESSION, {}, 6], [KEY, {}, 5]] as const) {
        const { project: _none, ...without } = { rights, surface: EMITTED, project };
        const checks = await chain(caller(answersOf(rights)), 'project' in scope ? without : { ...without, project });
        assert.deepEqual([checks.length, checks.filter((c) => !c.ok)], [links, []]);
        assert.deepEqual(checks.slice(0, 3).map((c) => c.seen), ['version 2026-10-25', '', JSON.stringify({ ...rights, bound: true })], 'what each saw');
        if (links > 4) assert.deepEqual(JSON.parse(checks[3]?.seen as string), SPACES);
        if (links > 5) assert.deepEqual(JSON.parse(checks[4]?.seen as string), { role: PROFILE.role, masking: PROFILE.masking });
    }
});

test('the surface not served, empty, of another version or with one thing of it changed breaks its links, and so does a client with no document to hold it to', async () => {
    assert.deepEqual(await broken(SESSION, { getSurface: refusal }), { [SERVES]: ['answered', 'a version named', 'operations for callers'], [SAME]: ['the same document'] });
    assert.deepEqual(await broken(SESSION, { getSurface: given({ info: EMITTED.info }) }), { [SERVES]: ['operations for callers'], [SAME]: ['the same document'] });
    for (const info of [{ title: 'TEST' }, { ...EMITTED.info, version: '' }]) assert.deepEqual(await broken(SESSION, { getSurface: given({ ...EMITTED, info }) }), { [SERVES]: ['a version named'], [SAME]: ['the same document'] });
    assert.deepEqual(await broken(SESSION, { getSurface: given({ ...EMITTED, info: { ...EMITTED.info, version: '2026-11-02' } }) }), { [SAME]: ['the same document'] });
    assert.deepEqual(await broken(SESSION, { getSurface: given({ ...EMITTED, paths: { '/v1/spaces': { get: { operationId: 'listSpaces', deprecated: true } } } }) }), { [SAME]: ['the same document'] });
    assert.deepEqual(await broken(SESSION, { getSurface: given({ ...EMITTED, 'x-gb-accounts': { url: 'https://accounts.example.test' } }) }), {}, "an account service's address is the installation's own to say");
    assert.deepEqual(await broken(SESSION, { getSurface: given({}) }, { surface: {} }), { [SERVES]: ['a version named', 'operations for callers'], [SAME]: ['the same document'] },
        'two empty documents are the same, and prove nothing');
});

test('certificates the anchor does not verify, or none, break their link', async () => {
    assert.deepEqual(await broken(SESSION, { getMaskerCertificates: { value: null, refused: { code: 'anchor_rollback' } } }), { [VERIFIED]: ['verified', 'a certificate there'] });
    assert.deepEqual(await broken(SESSION, { getMaskerCertificates: given({ certificates: [] }) }), { [VERIFIED]: ['a certificate there'] });
});

test("a credential with one right other than it was given, missing or one too many, breaks its link by that right's name", async () => {
    const session = (over: object) => broken(SESSION, { getCurrentCredential: given({ ...SESSION, bound: true, ...over }) });
    assert.deepEqual(await session({ subject: 'TEST-member' }), { [CREDENTIAL]: ['its subject'] });
    assert.deepEqual(await session({ sessionUse: 'admin' }), { [CREDENTIAL]: ['its use'] });
    assert.deepEqual(await session({ sessionUse: undefined, use: 'data' }), { [CREDENTIAL]: ['its use'] }, 'a member of another name is not the one the surface declares');
    assert.deepEqual(await session({ bound: false }), { [CREDENTIAL]: ['bound to its client key'] });
    const key = (over: object) => broken(KEY, { getCurrentCredential: given({ ...KEY, bound: true, ...over }) });
    for (const [over, name] of [
        [{ keyId: 'key_9' }, 'its key'], [{ appId: 'app_9' }, 'its app'], [{ projectId: 'prj_9' }, 'its project'], [{ spaces: SPACES }, 'the Spaces it writes, no other'], [{ spaces: [] }, 'the Spaces it writes, no other'],
        [{ readSpaces: [SPACES[0]] }, 'the Spaces it reads, no other'], [{ operations: ['search'] }, 'its operations, no other'], [{ operations: ['search', 'getJob', 'deleteDocument'] }, 'its operations, no other'],
        [{ operations: undefined }, 'its operations, no other'], [{ clear: 'forbidden' }, 'its clear'], [{ readClear: 'on_request' }, 'the clear of what it reads'], [{ bound: undefined }, 'bound to its client key'],
        [{ kind: 'session' }, 'its kind'], [{ families: { PERSON: { exit: 'forbidden', by: ['key'] } } }, "each family's exit, its project's"], [{ families: undefined }, "each family's exit, its project's"],
        [{ release: { PERSON: 'on_request' } }, "each name's release, its project's"],
    ] as const) assert.deepEqual(await key(over), { [CREDENTIAL]: [name] }, JSON.stringify(over));
});

test('a link whose call is refused says the refusal, its code and its next step, and the links after it still run', async () => {
    for (const [operation, links] of [['getSurface', [SERVES, SAME]], ['getMaskerCertificates', [VERIFIED]], ['getCurrentCredential', [CREDENTIAL]], ['listSpaces', [READS]], ['listProjects', [PROJECTS]]] as const) {
        const checks = await chain(caller({ ...answersOf(SESSION), [operation]: refusal }), { rights: SESSION, surface: EMITTED, project });
        assert.equal(checks.length, 6, operation);
        assert.deepEqual(checks.filter((c) => !c.ok).map((c) => c.what), links);
        assert.equal(checks.find((c) => c.what === links[0])?.seen, 'unauthorized: Sign in again (createSession).');
    }
});

test("the project's Spaces, her role in it and its masking profile are held whole, one missing, one too many or another breaking its link", async () => {
    assert.deepEqual(await broken(SESSION, { listSpaces: given({ data: [{ spaceId: SPACES[0] }] }) }), { [READS]: ['each of them, no other'] });
    assert.deepEqual(await broken(KEY, { listSpaces: given({ data: [...SPACES, 'space_9'].map((spaceId) => ({ spaceId })) }) }), { [READS]: ['each of them, no other'] });
    assert.deepEqual(await broken(KEY, { listSpaces: refusal }), { [READS]: ['answered', 'each of them, no other'] });
    const listed = (over: object) => broken(SESSION, { listProjects: given({ data: [{ ...PROFILE, ...over }] }) });
    assert.deepEqual(await listed({ projectId: 'prj_9' }), { [PROJECTS]: ['listed', 'her role', 'its masking profile'] });
    assert.deepEqual(await listed({ role: 'member' }), { [PROJECTS]: ['her role'] });
    for (const masking of [{ version: 1, off: ['amount', 'email'] }, { version: 2, off: ['email'] }, { version: 2, off: ['amount', 'email', 'phone'] }, undefined]) assert.deepEqual(await listed({ masking }), { [PROJECTS]: ['its masking profile'] }, JSON.stringify(masking));
});
