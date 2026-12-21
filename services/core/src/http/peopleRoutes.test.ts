// The routes of a project's people through the whole binding over a live Postgres (peopleRoutes.ts): what each caller is answered and what
// is written, the audit line with the write and with it alone; the subject's forms, refused before any statement or kept as given; the
// owner always administering; a removed administrator's keys on their next request; the pages and their cursor; and what each operation
// costs in every branch, its statements on the server's log and its round trips on the relay. What two connections decide between them is
// the repositories' (people.test.ts, administratorRemoval.test.ts, memberRemoval.test.ts), a caller changed at the lock secondDoorsHttp's.
// The closing grants the owner and the administrators give a project's writers (closingGrantRoutes.ts) the same way, and their row's form.
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { WRITERS_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { Administrator, AdministratorPage, ClosingGrant, ClosingGrantPage, Credential, Member, MemberPage, Removal } from '../../../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { readProjectCreation } from '../repositories/creations.ts';
import { apiKeyWorld, newClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { CLOSING_GRANT_WRITERS_MOST } from '../schema/index.ts';
import { idempotencyKeyDigest, operationFingerprint } from './administrationOperation.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness, type ProofChoice, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const OTHER = projectIdOf('people-other');
const [S1, GONE, THEIRS] = [spaceIdOf('s1'), spaceIdOf('gone'), spaceIdOf('theirs')];

before(async () => {
    h = await startHarness({ relay: {} });
    keys = apiKeyWorld(h.scratch);
    await rows(h).project(OTHER, 'owner-other');
    await rows(h).space(OTHER, THEIRS);
});
after(async () => { await h?.close(); });

let worlds = 0;

/** A project of its own with the Spaces `s1` and `gone`, tombstoned: its owner, an administrator by a grant, a member of `s1` and a stranger. */
async function peopleWorld() {
    const n = ++worlds;
    const w = { projectId: projectIdOf(`people-${n}`), owner: `owner-${n}`, admin: `admin-${n}`, member: `member-${n}`, stranger: `stranger-${n}` };
    await rows(h).project(w.projectId, w.owner);
    for (const space of [S1, GONE]) await rows(h).space(w.projectId, space);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${GONE}`;
    await keys.admin(w.projectId, w.admin, w.owner);
    await rows(h).member(w.projectId, S1, w.member);
    await rows(h).user(w.stranger);
    return w;
}
type World = Awaited<ReturnType<typeof peopleWorld>>;

const OPERATIONS = ['listAdministrators', 'addAdministrator', 'removeAdministrator', 'listMembers', 'addMember', 'removeMember'] as const;
type OperationId = typeof OPERATIONS[number];
const WRITES: readonly OperationId[] = ['addAdministrator', 'removeAdministrator', 'addMember', 'removeMember'];
const OF_A_SPACE: readonly OperationId[] = ['listMembers', 'addMember', 'removeMember'];

const targetOf = (operation: OperationId, projectId: string, space = S1): string => `/v1/projects/${projectId}/${{
    listAdministrators: 'administrators', addAdministrator: 'administrators', removeAdministrator: 'administrator-removals',
    listMembers: `spaces/${space}/members`, addMember: `spaces/${space}/members`, removeMember: `spaces/${space}/member-removals`,
}[operation]}`;

type Asked = { readonly subject?: string; readonly body?: unknown; readonly space?: string; readonly query?: string; readonly proof?: ProofChoice };

/** An operation asked with the bearer given, none where it is null. */
function ask(operation: OperationId, projectId: string, bearer: string | null, asked: Asked = {}): Promise<Reply> {
    const list = operation.startsWith('list');
    return h.request(list ? 'GET' : 'POST', `${targetOf(operation, projectId, asked.space)}${asked.query ?? ''}`, {
        headers: bearer === null ? {} : { authorization: `Bearer ${bearer}` },
        ...(list ? {} : { body: asked.body ?? { subject: asked.subject } }),
        ...(asked.proof === undefined ? {} : { proof: asked.proof }),
    });
}

const admin = async (subject: string) => (await h.signIn(subject, { use: 'admin' })).bearer;
const codeOf = (reply: Reply) => (reply.body as { code?: string } | null)?.code ?? null;
const answerOf = (reply: Reply) => [reply.status, codeOf(reply)];

/** What a write of this suite could have written, each row's version with it: a refusal leaves every one as it was. */
async function written(projectId: string) {
    const [row] = await h.scratch.sql`SELECT
        (SELECT count(*)::int FROM core.users) AS users,
        (SELECT json_agg(json_build_array(subject, granted_by, revoked_at IS NULL, revoked_by, xmin::text) ORDER BY subject) FROM core.project_admins WHERE project_id = ${projectId}) AS grants,
        (SELECT json_agg(json_build_array(cluster_id, subject, added_by, deleted_at IS NULL, deleted_by, xmin::text) ORDER BY cluster_id, subject) FROM core.cluster_members WHERE project_id = ${projectId}) AS members,
        (SELECT json_agg(json_build_array(actor_id, action, target_doc_path) ORDER BY occurred_at, action) FROM core.audit_logs WHERE project_id = ${projectId}) AS audit`;
    return row as { users: number; grants: unknown[][] | null; members: unknown[][] | null; audit: string[][] | null };
}

// ----------------------------------------------------------------------------------------------------------- the callers

/** The callers an administration write refuses, each by what it presents, and the answer: in the order a route refuses in. */
const REFUSED: ReadonlyArray<readonly [string, (w: World, key: WrittenKey) => Promise<{ readonly bearer: string | null; readonly proof?: ProofChoice }>, readonly [number, string], (string | undefined)?]> = [
    ['no bearer', async () => ({ bearer: null }), [401, 'unauthorized'], 'no_bearer'],
    ['an edge credential', async () => ({ bearer: `gbe_${'A'.repeat(43)}` }), [401, 'unbound_credential_edge_only']],
    ['an API key of the project, held by its administrator', async (_w, key) => ({ bearer: key.bearer, proof: { key: key.client.privateJwk } }), [401, 'unauthorized'], 'malformed_bearer'],
    ['the owner\'s session with no proof', async (w) => ({ bearer: await admin(w.owner), proof: false }), [401, 'client_proof_missing']],
    ['the owner\'s session with another key\'s proof', async (w) => ({ bearer: await admin(w.owner), proof: { key: newClientKey().privateJwk } }), [401, 'unauthorized'], 'client_proof_invalid'],
    ['the owner\'s session, logged out', async (w) => {
        const bearer = await admin(w.owner);
        assert.equal((await h.request('DELETE', '/v1/sessions/current', { headers: { authorization: `Bearer ${bearer}` } })).status, 204);
        return { bearer };
    }, [401, 'unauthorized'], 'no_live_session'],
    ['a member of a Space', async (w) => ({ bearer: await admin(w.member) }), [403, 'operation_not_permitted']],
    ['a member removed', async (w) => {
        await rows(h).member(w.projectId, S1, `left-${w.projectId}`);
        assert.deepEqual((await ask('removeMember', w.projectId, await admin(w.owner), { subject: `left-${w.projectId}` })).body, { removed: true });
        return { bearer: await admin(`left-${w.projectId}`) };
    }, [403, 'not_a_member']],
    ['a member of a Space tombstoned alone', async (w) => {
        await rows(h).member(w.projectId, GONE, `of-gone-${w.projectId}`);
        return { bearer: await admin(`of-gone-${w.projectId}`) };
    }, [403, 'not_a_member']],
    ['a member of another project\'s Space', async (w) => {
        await rows(h).member(OTHER, THEIRS, `elsewhere-${w.projectId}`);
        return { bearer: await admin(`elsewhere-${w.projectId}`) };
    }, [403, 'not_a_member']],
    ['an administrator removed', async (w) => {
        await keys.admin(w.projectId, `was-${w.projectId}`, w.owner);
        const bearer = await admin(`was-${w.projectId}`);
        assert.deepEqual((await ask('removeAdministrator', w.projectId, await admin(w.owner), { subject: `was-${w.projectId}` })).body, { removed: true });
        return { bearer };
    }, [403, 'not_a_member']],
    ['a stranger', async (w) => ({ bearer: await admin(w.stranger) }), [403, 'not_a_member']],
    ['the owner, with the data plane\'s session', async (w) => ({ bearer: await h.bearerFor(w.owner) }), [403, 'admin_session_required']],
    ['an administrator, with the data plane\'s session', async (w) => ({ bearer: await h.bearerFor(w.admin) }), [403, 'admin_session_required']],
];

test('each write by a caller that may not -- no credential, the edge\'s, a key, no proof, another key\'s, a session logged out, a member, one removed, an administrator removed, a stranger, a data plane\'s session: its own answer, and neither row, account nor audit line; the lists take either use, and refuse the rest', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const key = await keys.key({ projectId: w.projectId, appId: await keys.app(w.projectId), heldBy: w.admin, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    const subjects: Readonly<Record<string, string>> = { addAdministrator: 'nobody-yet', removeAdministrator: w.admin, addMember: 'nobody-yet', removeMember: w.member };
    for (const [who, present, answer, reason] of REFUSED) {
        const presented = await present(w, key);
        const before = await written(w.projectId);
        for (const operation of OPERATIONS) {
            const reply = await ask(operation, w.projectId, presented.bearer, { subject: subjects[operation], ...(presented.proof === undefined ? {} : { proof: presented.proof }) });
            if (answer[1] === 'admin_session_required' && !WRITES.includes(operation)) {
                assert.equal(reply.status, 200, `${operation} by ${who}: a read takes either use`);
                continue;
            }
            assert.deepEqual([answerOf(reply), reply.body], [[...answer], refusal(answer[1] as 'unauthorized')], `${operation} by ${who}`);
            if (reason !== undefined) assert.deepEqual(h.answered.at(-1)?.outcome, { reason }, `${operation} by ${who}: the reason, the outcome's`);
        }
        assert.deepEqual(await written(w.projectId), before, `${who}: nothing written`);
    }
});

test('each write by the owner and by an administrator: 200 and the declared answer, its row and its one audit line; asked again the same answer, and nothing written', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    for (const by of [w.owner, w.admin]) {
        const bearer = await admin(by);
        const person = `person-by-${by}`;
        const at = new Date(h.clock.now()).toISOString();
        for (const [operation, entry, line] of [
            ['addAdministrator', { subject: person, role: 'admin', grantedBy: by, grantedAt: at }, [by, 'administrator_added', `project_admins:${person}`]],
            ['addMember', { subject: person, addedBy: by, addedAt: at }, [by, 'member_added', `cluster_members:${S1}:${person}`]],
            ['removeAdministrator', { removed: true }, [by, 'administrator_removed', `project_admins:${person}`]],
            ['removeMember', { removed: true }, [by, 'member_removed', `cluster_members:${S1}:${person}`]],
        ] as const) {
            const before = await written(w.projectId);
            const reply = await ask(operation, w.projectId, bearer, { subject: person });
            assert.deepEqual([reply.status, reply.body], [200, entry], `${operation} by ${by}`);
            const schema = { addAdministrator: Administrator, addMember: Member, removeAdministrator: Removal, removeMember: Removal }[operation];
            assert.ok(schema.safeParse(reply.body).success, `${operation}: the declared answer`);
            const done = await written(w.projectId);
            assert.deepEqual(done.audit, [...before.audit ?? [], line], `${operation}: its audit line, one`);
            h.clock.advance(1_000);
            const again = await ask(operation, w.projectId, bearer, { subject: person });
            assert.deepEqual([again.status, again.body], [200, 'removed' in entry ? { removed: false } : entry], `${operation} asked again`);
            assert.deepEqual(await written(w.projectId), done, `${operation} asked again: nothing written`);
            h.clock.advance(-1_000);
        }
    }
});

test('a project that is not there is 404 project_not_found, another project\'s people are not a stranger\'s to touch, and a Space not there, tombstoned or of another project is 404 space_not_found: nothing written', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const before = [await written(w.projectId), await written(OTHER)];
    for (const operation of OPERATIONS) {
        assert.deepEqual(answerOf(await ask(operation, projectIdOf('of-nobody'), bearer, { subject: 'a-person' })), [404, 'project_not_found'], operation);
        assert.deepEqual(answerOf(await ask(operation, OTHER, bearer, { subject: 'a-person', space: THEIRS })), [403, 'not_a_member'], operation);
    }
    for (const operation of OF_A_SPACE) {
        for (const space of [spaceIdOf('nowhere'), GONE, THEIRS]) {
            assert.deepEqual(answerOf(await ask(operation, w.projectId, bearer, { subject: w.member, space })), [404, 'space_not_found'], `${operation} of ${space}`);
        }
        assert.equal((await ask(operation, w.projectId, bearer, { subject: 'in-s1' })).status, 200, 'the control, a live Space');
    }
    const [mine, theirs] = [await written(w.projectId), await written(OTHER)];
    assert.deepEqual(theirs, { ...before[1], users: theirs.users });
    assert.deepEqual([mine.grants, mine.audit?.map((line) => line[1])], [before[0]!.grants, ['member_added', 'member_removed']], 'the controls\' alone');
});

// ----------------------------------------------------------------------------------------------------------- the subject

const character = (code: number): string => String.fromCharCode(code);

test('a subject no row can hold, or a body that names none, is 400 on every write before any statement: a NUL and a lone surrogate the boundary\'s, a blank of any white space and a subject past its bound the route\'s', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const before = await written(w.projectId);
    const malformed = refusal('invalid_request', { issues: [{ path: '/subject', code: 'malformed_subject', message: 'A subject: not blank, no NUL, no unpaired surrogate, 2,048 bytes of UTF-8 at most' }] });
    for (const operation of WRITES) {
        const refused = async (what: string, body: unknown, expected: (reply: Reply) => void) => {
            h.log.clear();
            const reply = await ask(operation, w.projectId, bearer, { body });
            assert.equal(reply.status, 400, `${operation}, ${what}`);
            expected(reply);
            assert.deepEqual(h.log.statements(), [], `${operation}, ${what}: no statement`);
        };
        for (const [what, subject] of [['a NUL', `a${character(0)}b`], ['a high surrogate alone', `${character(0xd800)}x`], ['a low surrogate alone', `x${character(0xdc00)}`]] as const) {
            await refused(what, { subject }, (reply) => assert.equal(codeOf(reply), 'unstorable_text', what));
        }
        for (const blank of [' ', '\t\n\r', character(0xa0), character(0x3000), character(0x2028), character(0xfeff)]) {
            await refused(`a blank, U+${blank.charCodeAt(0).toString(16)}`, { subject: blank }, (reply) => assert.deepEqual(reply.body, malformed));
        }
        await refused('1,025 letters of two bytes', { subject: 'é'.repeat(1025) }, (reply) => {
            assert.deepEqual(reply.body, malformed);
            assert.deepEqual(h.answered.at(-1)?.outcome, { refusal: 'malformed_subject' });
        });
        for (const [what, body] of [
            ['2,049 bytes', { subject: 'x'.repeat(2049) }], ['an empty subject', { subject: '' }], ['no subject', {}], ['null', { subject: null }], ['a number', { subject: 7 }],
            ['a list', { subject: ['a'] }], ['a member besides', { subject: 'a', role: 'owner' }], ['a list for a body', ['a']],
        ] as const) {
            await refused(what, body, (reply) => {
                assert.equal(codeOf(reply), 'invalid_request', what);
                assert.deepEqual(h.answered.at(-1)?.outcome, { refusal: 'invalid_body' }, what);
            });
        }
    }
    assert.deepEqual(await written(w.projectId), before);
});

test('a body nested deep is refused at its structure, before any parse and any statement, by each write', async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const nested = (depth: number): unknown => (depth === 0 ? [] : [nested(depth - 1)]);
    for (const operation of WRITES) {
        h.log.clear();
        const reply = await ask(operation, w.projectId, bearer, { body: nested(1_000) });
        assert.deepEqual([reply.status, h.answered.at(-1)?.outcome, h.log.statements()], [400, { refusal: 'body_too_complex', bound: 'depth' }, []], operation);
    }
});

test('a subject is kept as it is given, byte for byte: a slash, a bar, a percent sign, a quote, dots, letters past ASCII, spaces around it, the longest a row holds; two that differ in their case or their composition are two people', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    // The longest, of no text an index row would compress: a key's row holds it beside the project and the Space.
    const longest = Array.from({ length: 24 }, (_, n) => createHash('sha512').update(String(n)).digest('base64').slice(0, 86)).join('').slice(0, 2048);
    const subjects = ['a/b', 'auth0|5f7c', '100%25', '%2e%2e%2f', '..', `"'\;--`, '{"$ref":1}', 'né日本😀', 'é', `e${character(0x301)}`, 'Case', 'case', ' spaced ', longest];
    for (const [add, remove, list] of [['addAdministrator', 'removeAdministrator', 'listAdministrators'], ['addMember', 'removeMember', 'listMembers']] as const) {
        for (const subject of subjects) {
            const reply = await ask(add, w.projectId, bearer, { subject });
            assert.deepEqual([reply.status, (reply.body as { subject: string }).subject], [200, subject], add);
        }
        const listed = async () => ((await ask(list, w.projectId, bearer, { query: '?limit=100' })).body as { data: { subject: string }[] }).data.map((e) => e.subject);
        const held = await listed();
        assert.deepEqual(subjects.filter((subject) => held.filter((s) => s === subject).length !== 1), [], `${list}: each once, as given`);
        for (const subject of subjects) assert.deepEqual((await ask(remove, w.projectId, bearer, { subject })).body, { removed: true }, `${remove}: the one named`);
        assert.deepEqual((await listed()).filter((subject) => subjects.includes(subject)), []);
    }
});

test('a person reads their own subject, by which an administrator adds them: from the add they see the project in the role it gave, from the removal no more', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const person = 'provider|a person of nobody\'s yet';
    const theirs = await h.bearerFor(person);
    const own = await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${theirs}` } });
    assert.ok(Credential.safeParse(own.body).success);
    const { subject } = own.body as { subject: string };
    assert.equal(subject, person);
    const role = async () => ((await h.request('GET', '/v1/projects', { headers: { authorization: `Bearer ${theirs}` } })).body as { data: { projectId: string; role: string }[] })
        .data.find((p) => p.projectId === w.projectId)?.role ?? null;
    assert.equal(await role(), null);
    for (const [add, remove, given] of [['addMember', 'removeMember', 'member'], ['addAdministrator', 'removeAdministrator', 'admin']] as const) {
        assert.equal((await ask(add, w.projectId, bearer, { subject })).status, 200);
        assert.equal(await role(), given);
        assert.deepEqual((await ask(remove, w.projectId, bearer, { subject })).body, { removed: true });
        assert.equal(await role(), null);
    }
});

// ------------------------------------------------------------------------------------------------------- the administrators

test('the owner always administers: an add of the owner answers the owner\'s entry and a removal is 409 owner_not_removable, by the owner and by an administrator, and nothing is written', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const before = await written(w.projectId);
    for (const by of [w.owner, w.admin]) {
        const bearer = await admin(by);
        const added = await ask('addAdministrator', w.projectId, bearer, { subject: w.owner });
        assert.deepEqual([added.status, added.body], [200, { subject: w.owner, role: 'owner', grantedBy: null, grantedAt: null }]);
        const removed = await ask('removeAdministrator', w.projectId, bearer, { subject: w.owner });
        assert.deepEqual([removed.status, removed.body], [409, refusal('owner_not_removable')]);
    }
    assert.deepEqual(await written(w.projectId), before);
});

test('an administrator removed: their key is refused on its next request and is not revoked, so that another administrator adopts it and the new one holds; their session writes no more; given the administration again, no key of before holds; one removes themself', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const appId = await keys.app(w.projectId);
    const keyOf = (): Promise<WrittenKey> => keys.key({ projectId: w.projectId, appId, heldBy: w.admin, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    const [adopted, kept] = [await keyOf(), await keyOf()];
    const holds = async (key: WrittenKey) => (await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${key.bearer}` }, proof: { key: key.client.privateJwk } })).status === 200;
    const revoked = async (key: WrittenKey) => (await h.scratch.sql<{ revoked_at: Date | null }[]>`SELECT revoked_at FROM core.api_keys WHERE key_id = ${key.keyId}`)[0]!.revoked_at;
    assert.deepEqual([await holds(adopted), await holds(kept)], [true, true], 'the control');
    const owner = await admin(w.owner);
    const theirs = await admin(w.admin);
    assert.deepEqual((await ask('removeAdministrator', w.projectId, owner, { subject: w.admin })).body, { removed: true });
    assert.deepEqual([await holds(adopted), await holds(kept), await revoked(adopted), await revoked(kept)], [false, false, null, null]);
    assert.deepEqual(answerOf(await ask('addMember', w.projectId, theirs, { subject: 'another' })), [403, 'not_a_member']);
    const fresh = newTestKey();
    const target = `/v1/projects/${w.projectId}/keys/${adopted.keyId}/adoptions`;
    const adoption = await h.request('POST', target, {
        headers: { authorization: `Bearer ${owner}`, 'idempotency-key': randomUUID() },
        body: { clientKey: fresh.jwk, clientKeyProof: keyProofOf(fresh, { method: 'POST', htu: `${ORIGIN}${target}`, iat: Math.floor(h.clock.now() / 1000), bearer: owner }) },
    });
    assert.equal(adoption.status, 201, JSON.stringify(adoption.body));
    const heir = (adoption.body as { apiKey: string }).apiKey;
    assert.equal((await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${heir}` }, proof: { key: { ...fresh.jwk, d: fresh.d } } })).status, 200);
    assert.equal((await ask('addAdministrator', w.projectId, owner, { subject: w.admin })).status, 200);
    assert.deepEqual([await holds(adopted), await holds(kept), await revoked(kept)], [false, false, null]);
    assert.deepEqual((await ask('removeAdministrator', w.projectId, theirs, { subject: w.admin })).body, { removed: true }, 'themself');
    assert.deepEqual([await holds(kept), answerOf(await ask('listAdministrators', w.projectId, theirs))], [false, [403, 'not_a_member']]);
});

// ----------------------------------------------------------------------------------------------------------------- the pages

type Page = { readonly data: readonly { readonly subject: string }[]; readonly nextCursor: string | null };

test('who administers a project and a Space\'s members, page after page: the owner first, then each by their subject, each once; the cursor names no subject, and the last page says none', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const people = Array.from({ length: 7 }, (_, n) => `page-${n}`);
    for (const subject of people) for (const add of ['addAdministrator', 'addMember'] as const) await ask(add, w.projectId, bearer, { subject });
    for (const [list, schema, entries] of [['listAdministrators', AdministratorPage, [w.owner, w.admin, ...people]], ['listMembers', MemberPage, [w.member, ...people]]] as const) {
        for (const limit of [1, 3, 100]) {
            const shown: string[] = [];
            let cursor: string | null = null;
            do {
                const reply: Reply = await ask(list, w.projectId, await h.bearerFor(w.admin), { query: `?limit=${limit}${cursor === null ? '' : `&cursor=${cursor}`}` });
                assert.equal(reply.status, 200, JSON.stringify(reply.body));
                assert.ok(schema.safeParse(reply.body).success, 'the declared page');
                const page = reply.body as Page;
                assert.ok(page.data.length <= limit);
                shown.push(...page.data.map((e) => e.subject));
                assert.ok(shown.length <= entries.length, 'the pages end');
                assert.ok(page.nextCursor === null || /^[a-f0-9]{64}$/.test(page.nextCursor), 'a cursor of a position\'s shape, no subject in it');
                cursor = page.nextCursor;
            } while (cursor !== null);
            assert.deepEqual(shown, entries, `${list}, ${limit} a page`);
        }
        assert.equal((await ask(list, w.projectId, bearer)).status, 200, 'no limit: the surface\'s default');
    }
});

test('a project of many administrators: a person\'s page of projects and the creation\'s answer asked again name the owner and the first twenty in force by their subject, whoever was added, and the list answers them all; the role of one past the twenty is theirs', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    await h.scratch.sql`INSERT INTO core.users (subject) SELECT 'many-' || lpad(n::text, 4, '0') FROM generate_series(1, 250) AS n`;
    await h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) SELECT ${w.projectId}, 'many-' || lpad(n::text, 4, '0'), ${w.owner} FROM generate_series(250, 1, -1) AS n`;
    // The first sixty of them ended: none is of the twenty.
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject <= 'many-0060' AND subject LIKE 'many-%'`;
    const all = (await h.scratch.sql<{ subject: string }[]>`SELECT subject FROM core.project_admins WHERE project_id = ${w.projectId} AND revoked_at IS NULL ORDER BY subject`).map((row) => row.subject);
    for (const [who, role] of [[w.owner, 'owner'], ['many-0250', 'admin'], [w.member, 'member']] as const) {
        const reply = await h.request('GET', '/v1/projects', { headers: { authorization: `Bearer ${await h.bearerFor(who)}` } });
        const [project] = (reply.body as { data: { projectId: string; role: string; administrators: string[] }[] }).data.filter((p) => p.projectId === w.projectId);
        assert.deepEqual([project?.role, project?.administrators], [role, [w.owner, ...all.slice(0, 20)]], who);
    }
    // The creation's answer, asked again: the same names.
    const [keyDigest, owner] = ['a'.repeat(64), await h.signIn(w.owner, { use: 'admin' })];
    await h.scratch.sql`UPDATE core.projects SET created_by = ${w.owner}, creation_key_digest = ${keyDigest}, creation_fingerprint = ${'b'.repeat(64)} WHERE project_id = ${w.projectId}`;
    const made = await readProjectCreation(h.database.db, { tokenHash: bearerSecretHash(owner.bearer), at: h.clock.now(), thumbprint: owner.key.thumbprint }, w.owner, keyDigest);
    assert.deepEqual(made.found?.grants, all.slice(0, 20));
    const listed: string[] = [];
    for (let cursor: string | null = ''; cursor !== null && listed.length < 400;) {
        const page: Page = (await ask('listAdministrators', w.projectId, await h.bearerFor(w.owner), { query: `?limit=100${cursor === '' ? '' : `&cursor=${cursor}`}` })).body as Page;
        listed.push(...page.data.map((e) => e.subject));
        cursor = page.nextCursor;
    }
    assert.deepEqual(listed, [w.owner, ...all]);
});

test('a person added and one removed between two pages: the next page starts past the last entry shown, removed since or not, and misses and repeats none that stayed', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    for (const [list, add, remove, first] of [['listAdministrators', 'addAdministrator', 'removeAdministrator', 3], ['listMembers', 'addMember', 'removeMember', 2]] as const) {
        for (const subject of ['between-b', 'between-d', 'between-f', 'between-h']) await ask(add, w.projectId, bearer, { subject });
        const start = (await ask(list, w.projectId, bearer, { query: `?limit=${first + 1}` })).body as Page;
        assert.equal(start.data.at(-1)?.subject, list === 'listMembers' ? 'between-f' : 'between-d');
        await ask(remove, w.projectId, bearer, { subject: start.data.at(-1)!.subject });
        for (const subject of ['between-a', 'between-g']) await ask(add, w.projectId, bearer, { subject });
        const rest = (await ask(list, w.projectId, bearer, { query: `?limit=100&cursor=${start.nextCursor}` })).body as Page;
        assert.deepEqual(rest.data.map((e) => e.subject).filter((subject) => subject.startsWith('between-')), list === 'listMembers' ? ['between-g', 'between-h'] : ['between-f', 'between-g', 'between-h']);
    }
});

test('a cursor of another shape is 400 invalid_cursor before any statement, and a position the list does not hold after the caller\'s refusals: another list\'s, another project\'s, a digest of nobody', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const [bearer, stranger] = [await admin(w.owner), await h.bearerFor(w.stranger)];
    await ask('addMember', w.projectId, bearer, { subject: 'second-member' });
    const invalid = refusal('invalid_request', { issues: [{ in: 'query', name: 'cursor', code: 'invalid_cursor' }] });
    const cursorOf = async (list: OperationId) => ((await ask(list, w.projectId, bearer, { query: '?limit=1' })).body as Page).nextCursor as string;
    const [administrators, members] = [await cursorOf('listAdministrators'), await cursorOf('listMembers')];
    for (const [list, theirs, own] of [['listAdministrators', members, administrators], ['listMembers', administrators, members]] as const) {
        for (const cursor of ['x', own.slice(1), own.toUpperCase(), `${own}0`, own.replace(/^./, 'g')]) {
            h.log.clear();
            const reply = await ask(list, w.projectId, bearer, { query: `?cursor=${cursor}` });
            assert.deepEqual([reply.status, reply.body, h.log.statements()], [400, invalid, []], `${list}: ${cursor}`);
        }
        for (const cursor of [theirs, 'a'.repeat(64)]) {
            const reply = await ask(list, w.projectId, bearer, { query: `?cursor=${cursor}` });
            assert.deepEqual([reply.status, reply.body], [400, invalid], `${list}: a position it does not hold`);
            assert.deepEqual(answerOf(await ask(list, w.projectId, stranger, { query: `?cursor=${cursor}` })), [403, 'not_a_member'], 'the caller first');
        }
        assert.deepEqual(answerOf(await ask(list, w.projectId, stranger, { query: `?cursor=${own}` })), [403, 'not_a_member']);
        assert.equal((await ask(list, w.projectId, bearer, { query: `?cursor=${own}` })).status, 200, 'the control, its own');
    }
});

// ------------------------------------------------------------------------------------------------------------------- the costs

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

/** What `statement` locks, held by a transaction of the suite's own -- on its own connection, which the relay does not count -- until released. */
async function holding(statement: (tx: typeof h.scratch.sql) => Promise<unknown>): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await statement(tx as unknown as typeof h.scratch.sql);
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

/** Resolves once `n` backends of the scratch database wait on a lock; rejects if `reply` settles first. */
const waitingOnLocks = (t: TestContext, n: number, reply: Promise<unknown>) => heldWaitsReach(t, h.scratch.sql, h.scratch.name, n, 'the request', reply);

test('what each operation costs: a list, an add and a member\'s removal one statement and two round trips, whatever they came to; a person\'s own subject the one its credential cost', { timeout: 60_000 }, async (t) => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    await ask('listMembers', w.projectId, bearer);
    const asked: ReadonlyArray<readonly [string, () => Promise<Reply>, number]> = [
        ['who administers', () => ask('listAdministrators', w.projectId, bearer), 200],
        ['the members', () => ask('listMembers', w.projectId, bearer), 200],
        ['a page of the members past a position', async () => ask('listMembers', w.projectId, bearer, { query: `?cursor=${'a'.repeat(64)}` }), 400],
        ['an administrator added', () => ask('addAdministrator', w.projectId, bearer, { subject: 'counted' }), 200],
        ['an administrator added again', () => ask('addAdministrator', w.projectId, bearer, { subject: 'counted' }), 200],
        ['the owner added', () => ask('addAdministrator', w.projectId, bearer, { subject: w.owner }), 200],
        ['a member added', () => ask('addMember', w.projectId, bearer, { subject: 'counted' }), 200],
        ['a member added again', () => ask('addMember', w.projectId, bearer, { subject: 'counted' }), 200],
        ['a member added to no Space', () => ask('addMember', w.projectId, bearer, { subject: 'counted', space: spaceIdOf('nowhere') }), 404],
        ['a member removed', () => ask('removeMember', w.projectId, bearer, { subject: 'counted' }), 200],
        ['a member removed again', () => ask('removeMember', w.projectId, bearer, { subject: 'counted' }), 200],
        ['a person\'s own credential', () => h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${bearer}` } }), 200],
    ];
    for (const [what, send, status] of asked) {
        const { reply, cost } = await counted(t, what, send);
        assert.deepEqual([reply.status, cost], [status, '1 and 2'], what);
    }
    const data = await h.bearerFor(w.owner);
    for (const operation of WRITES) {
        const { reply, cost } = await counted(t, `${operation} refused at its caller`, () => ask(operation, w.projectId, data, { subject: 'counted' }));
        assert.deepEqual([answerOf(reply), cost], [[403, 'admin_session_required'], '1 and 2'], operation);
    }
});

test('an administrator\'s removal: 5 statements and 8 round trips, committed -- a grant ended, none to end, the owner refused -- and rolled back where its caller changed while it waited; its caller refused at the first read, one statement, before any lock', { timeout: 60_000 }, async (t) => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const remove = (subject: string, by = bearer) => ask('removeAdministrator', w.projectId, by, { subject });
    await remove('nobody');
    for (const [what, subject, answer] of [['a grant ended', w.admin, [200, null]], ['none to end', w.admin, [200, null]], ['the owner refused', w.owner, [409, 'owner_not_removable']]] as const) {
        const { reply, cost, last } = await counted(t, what, () => remove(subject));
        assert.deepEqual([answerOf(reply), cost, last], [[...answer], '5 and 8', 'commit'], what);
    }
    await ask('addAdministrator', w.projectId, bearer, { subject: 'caller' });
    const caller = await admin('caller');
    await remove('nobody', caller);
    const lock = await holding((tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', 'nobody'])}, 0))`);
    let rolledBack: Awaited<ReturnType<typeof counted>>;
    try {
        rolledBack = await counted(t, 'its caller removed while it waited', async () => {
            const pending = remove('nobody', caller);
            await waitingOnLocks(t, 1, pending);
            await h.scratch.sql`UPDATE core.project_admins SET revoked_at = greatest(now(), granted_at), revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = 'caller'`;
            await lock.release();
            return pending;
        });
    } finally {
        await lock.release();
    }
    assert.deepEqual([answerOf(rolledBack.reply), rolledBack.cost, rolledBack.last], [[403, 'not_a_member'], '5 and 8', 'rollback']);
    const refused = await counted(t, 'its caller refused at the read', () => remove('nobody', caller));
    assert.deepEqual([answerOf(refused.reply), refused.cost], [[403, 'not_a_member'], '1 and 2']);
});

test('two adds of one person at once: the second, which waited for the first, reads the entry it made in a statement of its own, 2 statements and 4 round trips, and answers it', { timeout: 60_000 }, async (t) => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    for (const add of ['addAdministrator', 'addMember'] as const) {
        const race = async (subject: string) => {
            // The first held at its row's foreign key, the row written and not committed: the project's, or the Space's.
            const pause = await holding((tx) => (add === 'addMember'
                ? tx`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${S1} FOR UPDATE`
                : tx`SELECT 1 FROM core.projects WHERE project_id = ${w.projectId} FOR UPDATE`));
            let won: Promise<Reply>;
            let lost: Awaited<ReturnType<typeof counted>>;
            try {
                h.log.clear();
                won = ask(add, w.projectId, bearer, { subject });
                await waitingOnLocks(t, 1, won);
                await h.log.until((statements) => statements.some((text) => /^\s*with caller as\b/i.test(text)));
                lost = await counted(t, `${add} that lost the race`, async () => {
                    const pending = ask(add, w.projectId, bearer, { subject });
                    await waitingOnLocks(t, 2, pending);
                    await pause.release();
                    return pending;
                });
            } finally {
                await pause.release();
            }
            return { won: await won, lost };
        };
        // Once cold, the second request's connection opened by it; then warm, the counts.
        await race('raced-cold');
        const { won, lost } = await race('raced-warm');
        assert.deepEqual([won.status, lost.reply.status, lost.reply.body, lost.cost], [200, 200, won.body, '2 and 4'], add);
        const { audit } = await written(w.projectId);
        assert.equal(audit?.filter((line) => line[2]?.endsWith(':raced-warm') && line[1] === (add === 'addMember' ? 'member_added' : 'administrator_added')).length, 1, 'one line');
    }
});

// ----------------------------------------------------------------------------------------------------------------------- the log

test('no line of the log and no outcome names a person: an add, its again, a removal, a list, each refusal of a subject, and a statement that failed', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const MARK = 'person-no-line-names';
    const from = h.lines.length;
    const answered = h.answered.length;
    for (const operation of OPERATIONS) {
        for (const subject of [MARK, MARK, `${MARK}${character(0)}`, `${MARK}${'é'.repeat(1025)}`, MARK.repeat(200)]) await ask(operation, w.projectId, bearer, { subject });
    }
    // A failed statement's: its parameters, the subject among them, are the driver's error's, and reach no line.
    await h.scratch.sql`ALTER TABLE core.audit_logs ADD CONSTRAINT no_people CHECK (action NOT LIKE 'member%') NOT VALID`;
    const failed = await ask('addMember', w.projectId, bearer, { subject: MARK });
    await h.scratch.sql`ALTER TABLE core.audit_logs DROP CONSTRAINT no_people`;
    assert.deepEqual([failed.status, h.answered.at(-1)?.outcome], [500, { failure: 'PeopleStoreFailure', code: '23514' }]);
    const lines = h.lines.slice(from);
    assert.ok(lines.length >= OPERATIONS.length * 5 + 1, `the control: ${lines.length} lines`);
    assert.ok(!JSON.stringify(lines).includes('no-line-names') && !JSON.stringify(h.answered.slice(answered).map((a) => a.outcome)).includes('no-line-names'));
});

// ---------------------------------------------------------------------------------------------------------------- the closing grants

const GRANT_OPERATIONS = ['createClosingGrant', 'listClosingGrants', 'deleteClosingGrant'] as const;
type GrantOperation = typeof GRANT_OPERATIONS[number];

type GrantAsked = { readonly body?: unknown; readonly grantId?: string; readonly key?: string | null; readonly query?: string; readonly proof?: ProofChoice };

/** A grant's operation asked with the bearer given, none where it is null: a creation under `key`, a key of its own unless given, none where null. */
function grant(operation: GrantOperation, projectId: string, bearer: string | null, asked: GrantAsked = {}): Promise<Reply> {
    const headers: Record<string, string> = bearer === null ? {} : { authorization: `Bearer ${bearer}` };
    const proof = asked.proof === undefined ? {} : { proof: asked.proof };
    if (operation === 'listClosingGrants') return h.request('GET', `/v1/projects/${projectId}/closing-grants${asked.query ?? ''}`, { headers, ...proof });
    if (operation === 'deleteClosingGrant') return h.request('DELETE', `/v1/projects/${projectId}/closing-grants/${asked.grantId ?? `grt_${'0'.repeat(24)}`}`, { headers, ...proof });
    const key = asked.key === undefined ? randomUUID() : asked.key;
    return h.request('POST', `/v1/projects/${projectId}/closing-grants`, {
        headers: { ...headers, ...(key === null ? {} : { 'idempotency-key': key }) }, body: asked.body ?? {}, ...proof,
    });
}

/** A type of the project's catalog, as an agent declares one: its id, which every version and rename of it keeps. */
async function typeOf(projectId: string, name: string): Promise<string> {
    const [{ id }] = await h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${projectId}, ${name}, 1, 'declared', 'A scope of a closing grant.', '[{"name": "site", "type": "string", "description": "The site.", "required": false}]',
            '[]', 'each', '[]') RETURNING type_id AS id`;
    return id;
}

/** A world's writers: an app of the project, and a key of it its administrator holds, named by its lineage, its own id. */
async function writersOf(w: World): Promise<{ readonly appId: string; readonly key: WrittenKey }> {
    const appId = await keys.app(w.projectId);
    return { appId, key: await keys.key({ projectId: w.projectId, appId, heldBy: w.admin, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) }) };
}

/** What a grant's operation could have written: the project's grants, each row whole, and the audit lines of its grants. */
async function grantsWritten(projectId: string) {
    const [row] = await h.scratch.sql`SELECT
        (SELECT json_agg(json_build_array(grant_id, writers, type_id, cluster_id, granted_by, granted_at) ORDER BY grant_id) FROM core.closing_grants WHERE project_id = ${projectId}) AS grants,
        (SELECT json_agg(json_build_array(actor_kind, actor_id, action, target_doc_path) ORDER BY occurred_at, action) FROM core.audit_logs
            WHERE project_id = ${projectId} AND target_collection = 'closing_grants') AS audit`;
    return row as { grants: unknown[][] | null; audit: string[][] | null };
}

test('a closing grant given by the owner and by an administrator, of a Space and of a type: 201 and the declared answer, its row and its audit line; the list; deleted, 204, gone with its audit line, and asked again 404', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const { appId, key } = await writersOf(w);
    const type = await typeOf(w.projectId, 'closing_scope');
    for (const by of [w.owner, w.admin]) {
        const bearer = await admin(by);
        const at = new Date(h.clock.now()).toISOString();
        const before = await grantsWritten(w.projectId);
        const ofSpace = await grant('createClosingGrant', w.projectId, bearer, { body: { writers: [appId, key.lineageId], spaceId: S1 } });
        const ofType = await grant('createClosingGrant', w.projectId, bearer, { body: { writers: [key.lineageId, appId], typeId: type } });
        const [spaceGrant, typeGrant] = [ofSpace.body as { grantId: string }, ofType.body as { grantId: string }];
        assert.match(spaceGrant.grantId, /^grt_[a-f0-9]{24}$/);
        assert.deepEqual([ofSpace.status, ofSpace.body], [201, { grantId: spaceGrant.grantId, writers: [appId, key.lineageId], typeId: null, spaceId: S1, grantedBy: by, grantedAt: at }],
            `a grant of the Space by ${by}`);
        assert.deepEqual([ofType.status, ofType.body], [201, { grantId: typeGrant.grantId, writers: [key.lineageId, appId], typeId: type, spaceId: null, grantedBy: by, grantedAt: at }],
            `a grant of a type by ${by}`);
        assert.ok(ClosingGrant.safeParse(ofSpace.body).success && ClosingGrant.safeParse(ofType.body).success, 'the declared answer');
        const given = await grantsWritten(w.projectId);
        assert.deepEqual(given.audit, [...before.audit ?? [], ...[spaceGrant, typeGrant].map((g) => ['subject', by, 'closing_grant_created', `closing_grants:${g.grantId}`])],
            `an audit line a grant, by ${by}`);
        assert.deepEqual(given.grants?.filter((row) => row[0] === spaceGrant.grantId || row[0] === typeGrant.grantId).map((row) => row.slice(1, 5)).sort(),
            [[[appId, key.lineageId], null, S1, by], [[key.lineageId, appId], type, null, by]].sort(), `the rows as given, by ${by}`);
        const listed = await grant('listClosingGrants', w.projectId, bearer);
        const ids = (listed.body as { data: Array<{ grantId: string }> }).data.map((g) => g.grantId);
        assert.deepEqual([listed.status, ids.includes(spaceGrant.grantId) && ids.includes(typeGrant.grantId), (listed.body as { nextCursor: unknown }).nextCursor], [200, true, null]);
        assert.ok(ClosingGrantPage.safeParse(listed.body).success, 'the declared page');
        const deleted = await grant('deleteClosingGrant', w.projectId, bearer, { grantId: spaceGrant.grantId });
        assert.deepEqual([deleted.status, deleted.body], [204, undefined], `deleted by ${by}`);
        const left = await grantsWritten(w.projectId);
        assert.ok(!(left.grants ?? []).some((row) => row[0] === spaceGrant.grantId), 'its row gone');
        assert.deepEqual(left.audit?.at(-1), ['subject', by, 'closing_grant_deleted', `closing_grants:${spaceGrant.grantId}`], 'its audit line');
        assert.ok(!((await grant('listClosingGrants', w.projectId, bearer)).body as { data: Array<{ grantId: string }> }).data.some((g) => g.grantId === spaceGrant.grantId), 'listed no more');
        assert.deepEqual(answerOf(await grant('deleteClosingGrant', w.projectId, bearer, { grantId: spaceGrant.grantId })), [404, 'closing_grant_not_found'], 'deleted again');
        assert.deepEqual(await grantsWritten(w.projectId), left, 'nothing written by the deletion asked again');
    }
});

test('each grant\'s operation by a caller that may not -- no credential, the edge\'s, a key, no proof, another key\'s, a session logged out, a member, one removed, an administrator removed, a stranger, a data plane\'s session: its own answer, and neither row nor audit line; the list takes either use, and refuses the rest', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const { appId, key } = await writersOf(w);
    const given = (await grant('createClosingGrant', w.projectId, await admin(w.owner), { body: { writers: [appId, key.lineageId], spaceId: S1 } })).body as { grantId: string };
    const asked: Readonly<Record<GrantOperation, GrantAsked>> = {
        createClosingGrant: { body: { writers: [appId, key.lineageId], spaceId: S1 } }, listClosingGrants: {}, deleteClosingGrant: { grantId: given.grantId },
    };
    for (const [who, present, answer, reason] of REFUSED) {
        const presented = await present(w, key);
        const before = await grantsWritten(w.projectId);
        for (const operation of GRANT_OPERATIONS) {
            const reply = await grant(operation, w.projectId, presented.bearer, { ...asked[operation], ...(presented.proof === undefined ? {} : { proof: presented.proof }) });
            if (answer[1] === 'admin_session_required' && operation === 'listClosingGrants') {
                assert.equal(reply.status, 200, `${operation} by ${who}: a read takes either use`);
                continue;
            }
            assert.deepEqual([answerOf(reply), reply.body], [[...answer], refusal(answer[1] as 'unauthorized')], `${operation} by ${who}`);
            if (reason !== undefined) assert.deepEqual(h.answered.at(-1)?.outcome, { reason }, `${operation} by ${who}: the reason, the outcome's`);
        }
        assert.deepEqual(await grantsWritten(w.projectId), before, `${who}: nothing written`);
    }
});

test('a writer that is no app of the project, or one removed, is 404 app_not_found, and one that is the lineage of no key of it 404 key_not_found, each by its places in writerPositions; a type the catalog does not hold 404 type_not_found, a Space tombstoned, of another project or of none 404 space_not_found; nothing written', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const { appId, key } = await writersOf(w);
    const removed = await keys.app(w.projectId);
    await h.scratch.sql`UPDATE core.apps SET deleted_at = now(), deleted_by = ${w.owner} WHERE app_id = ${removed}`;
    const theirApp = await keys.app(OTHER);
    const theirKey = await keys.key({ projectId: OTHER, appId: theirApp, heldBy: 'owner-other', spaceIds: [THEIRS], createdAt: new Date(h.clock.now() - 1_000) });
    // An heir names its lineage, the key it rotated, and is no lineage of its own.
    const heir = await keys.replace(key, 'rotation', { heldBy: w.admin, spaceIds: [S1], createdAt: new Date(h.clock.now() - 500) }, new Date(h.clock.now() + 60_000));
    const ours = await typeOf(w.projectId, 'closing_ours');
    const theirs = await typeOf(OTHER, 'closing_theirs');
    const before = await grantsWritten(w.projectId);
    for (const [what, body, answer, positions] of [
        ['an app of another project', { writers: [theirApp, key.lineageId], spaceId: S1 }, [404, 'app_not_found'], [0]],
        ['an app removed', { writers: [key.lineageId, removed], spaceId: S1 }, [404, 'app_not_found'], [1]],
        ['an app of none, beside a key of another project and a key of none', { writers: [appId, `app_${'0'.repeat(24)}`, theirKey.lineageId, `key_${'0'.repeat(24)}`], spaceId: S1 },
            [404, 'app_not_found'], [1]],
        ['a key of another project and a key of none', { writers: [appId, theirKey.lineageId, `key_${'0'.repeat(24)}`], typeId: ours }, [404, 'key_not_found'], [1, 2]],
        ['a key that is an heir, of the lineage of another', { writers: [appId, heir.keyId], spaceId: S1 }, [404, 'key_not_found'], [1]],
        ['a writer refused before a Space tombstoned', { writers: [theirApp, key.lineageId], spaceId: GONE }, [404, 'app_not_found'], [0]],
        ['a type of another project', { writers: [appId, key.lineageId], typeId: theirs }, [404, 'type_not_found'], null],
        ['a type of none', { writers: [appId, key.lineageId], typeId: `typ_${'0'.repeat(24)}` }, [404, 'type_not_found'], null],
        ['a Space tombstoned', { writers: [appId, key.lineageId], spaceId: GONE }, [404, 'space_not_found'], null],
        ['a Space of another project', { writers: [appId, key.lineageId], spaceId: THEIRS }, [404, 'space_not_found'], null],
        ['a Space of none', { writers: [appId, key.lineageId], spaceId: spaceIdOf('nowhere') }, [404, 'space_not_found'], null],
    ] as const) {
        const reply = await grant('createClosingGrant', w.projectId, bearer, { body });
        assert.deepEqual([answerOf(reply), (reply.body as { writerPositions?: unknown }).writerPositions ?? null], [[...answer], positions], what);
    }
    assert.deepEqual(await grantsWritten(w.projectId), before, 'nothing written');
    const controls = [{ writers: [appId, heir.lineageId], typeId: ours }, { writers: [key.lineageId, appId], spaceId: S1 }];
    for (const body of controls) assert.equal((await grant('createClosingGrant', w.projectId, bearer, { body })).status, 201, `the control: ${JSON.stringify(body)}`);
});

test('a body that names no grant is 400 before any statement: one writer, a writer twice, more than the read\'s bound, a writer, a type or a Space of another form, both scopes or none; and a creation with no Idempotency-Key, or one of another form', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const { appId, key } = await writersOf(w);
    const many = Array.from({ length: WRITERS_MOST + 1 }, (_, n) => `app_${n.toString(16).padStart(24, '0')}`);
    const before = await grantsWritten(w.projectId);
    for (const body of [
        { writers: [appId], spaceId: S1 }, { writers: [appId, appId], spaceId: S1 }, { writers: many, spaceId: S1 }, { writers: [appId, 'mine'], spaceId: S1 },
        { writers: [appId, key.lineageId.toUpperCase()], spaceId: S1 }, { writers: [appId, key.lineageId], typeId: 'typ_x' }, { writers: [appId, key.lineageId], spaceId: 'default' },
        { writers: [appId, key.lineageId], spaceId: S1, typeId: `typ_${'0'.repeat(24)}` }, { writers: [appId, key.lineageId] }, { writers: [appId, key.lineageId], spaceId: S1, label: 'x' },
    ]) {
        h.log.clear();
        assert.deepEqual(answerOf(await grant('createClosingGrant', w.projectId, bearer, { body })), [400, 'invalid_request'], JSON.stringify(body).slice(0, 120));
        assert.deepEqual(h.log.statements(), [], 'no statement');
    }
    for (const [header, code] of [[null, 'idempotency_key_required'], [randomUUID().toUpperCase(), 'malformed_idempotency_key']] as const) {
        h.log.clear();
        assert.deepEqual(answerOf(await grant('createClosingGrant', w.projectId, bearer, { body: { writers: [appId, key.lineageId], spaceId: S1 }, key: header })), [400, code]);
        assert.deepEqual(h.log.statements(), [], 'no statement');
    }
    assert.deepEqual(await grantsWritten(w.projectId), before, 'nothing written');
});

test('a creation asked again with its Idempotency-Key and the same body answers the grant of the first time, nothing written; another body under the key, or the key in another project, 422; once the grant is deleted its key names nothing, and gives a grant anew', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const { appId, key } = await writersOf(w);
    const operation = randomUUID();
    const body = { writers: [appId, key.lineageId], spaceId: S1 };
    const first = await grant('createClosingGrant', w.projectId, bearer, { body, key: operation });
    assert.equal(first.status, 201);
    const done = await grantsWritten(w.projectId);
    h.clock.advance(1_000);
    const again = await grant('createClosingGrant', w.projectId, bearer, { body, key: operation });
    assert.deepEqual([again.status, again.body, h.answered.at(-1)?.outcome], [201, first.body, { repeated: true }], 'the first answer, said asked again');
    assert.deepEqual(await grantsWritten(w.projectId), done, 'nothing written asked again');
    const reused = await grant('createClosingGrant', w.projectId, bearer, { body: { writers: [key.lineageId, appId], spaceId: S1 }, key: operation });
    assert.deepEqual([answerOf(reused), reused.body], [[422, 'idempotency_key_reused'], refusal('idempotency_key_reused')], 'another body under the key');
    // The key of an administrator of two projects, whose grant of one it named first.
    const otherOwner = await admin('owner-other');
    const theirApp = await keys.app(OTHER);
    const theirKey = await keys.key({ projectId: OTHER, appId: theirApp, heldBy: 'owner-other', spaceIds: [THEIRS], createdAt: new Date(h.clock.now() - 1_000) });
    const theirs = { writers: [theirApp, theirKey.lineageId], spaceId: THEIRS };
    const ownKey = randomUUID();
    assert.equal((await grant('createClosingGrant', OTHER, otherOwner, { body: theirs, key: ownKey })).status, 201, 'the control: a grant of the other project under a key of its owner');
    await keys.admin(w.projectId, 'owner-other', w.owner);
    const elsewhere = await grant('createClosingGrant', w.projectId, otherOwner, { body, key: ownKey });
    assert.deepEqual(answerOf(elsewhere), [422, 'idempotency_key_reused'], 'the key of a grant of another project');
    assert.deepEqual(await grantsWritten(w.projectId), done, 'nothing written under the key reused');
    const deleted = await grant('deleteClosingGrant', w.projectId, bearer, { grantId: (first.body as { grantId: string }).grantId });
    assert.equal(deleted.status, 204);
    const anew = await grant('createClosingGrant', w.projectId, bearer, { body, key: operation });
    assert.equal(anew.status, 201, 'its key names nothing once its grant is gone');
    assert.notEqual((anew.body as { grantId: string }).grantId, (first.body as { grantId: string }).grantId, 'a grant anew, an id of its own');
    h.clock.advance(-1_000);
});

test('the list of a project\'s grants, page after page by their ids, each once, the last page saying none; a cursor of another form 400 before any statement; another project\'s grants never in it', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const { appId, key } = await writersOf(w);
    const ids: string[] = [];
    for (let n = 0; n < 5; n++) ids.push(((await grant('createClosingGrant', w.projectId, bearer, { body: { writers: [appId, key.lineageId], spaceId: S1 } })).body as { grantId: string }).grantId);
    const read: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 5; page++) {
        const reply = await grant('listClosingGrants', w.projectId, bearer, { query: `?limit=2${cursor === null ? '' : `&cursor=${cursor}`}` });
        const body = reply.body as { data: Array<{ grantId: string }>; nextCursor: string | null };
        read.push(...body.data.map((g) => g.grantId));
        cursor = body.nextCursor;
        if (cursor === null) break;
    }
    assert.deepEqual(read, [...ids].sort(), 'each once, by its id');
    assert.equal(cursor, null, 'the last page says none');
    h.log.clear();
    assert.deepEqual(answerOf(await grant('listClosingGrants', w.projectId, bearer, { query: '?cursor=grt_x' })), [400, 'invalid_request']);
    assert.deepEqual(h.log.statements(), [], 'no statement');
    const theirs = (await grant('listClosingGrants', OTHER, await admin('owner-other'))).body as { data: Array<{ grantId: string }> };
    assert.ok(!theirs.data.some((g) => ids.includes(g.grantId)), 'another project\'s list');
    assert.deepEqual(answerOf(await grant('deleteClosingGrant', OTHER, await admin('owner-other'), { grantId: ids[0] })), [404, 'closing_grant_not_found'], 'nor its deletion');
    assert.ok((await grantsWritten(w.projectId)).grants?.some((row) => row[0] === ids[0]), 'kept');
});

test('what each grant\'s operation costs: a creation and a deletion 2 statements and 4 round trips, given, asked again or refused at what it names, deleted or none; a list 1 and 2; refused at its caller 1 and 2', { timeout: 60_000 }, async (t) => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const { appId, key } = await writersOf(w);
    await grant('listClosingGrants', w.projectId, bearer);
    const operation = randomUUID();
    const body = { writers: [appId, key.lineageId], spaceId: S1 };
    const given = await counted(t, 'a grant given', () => grant('createClosingGrant', w.projectId, bearer, { body, key: operation }));
    assert.deepEqual([given.reply.status, given.cost], [201, '2 and 4'], 'a grant given');
    const grantId = (given.reply.body as { grantId: string }).grantId;
    const asked: ReadonlyArray<readonly [string, () => Promise<Reply>, number, string]> = [
        ['a grant asked again', () => grant('createClosingGrant', w.projectId, bearer, { body, key: operation }), 201, '2 and 4'],
        ['a grant refused at its writers', () => grant('createClosingGrant', w.projectId, bearer, { body: { writers: [appId, `key_${'0'.repeat(24)}`], spaceId: S1 } }), 404, '2 and 4'],
        ['a grant refused at its Space', () => grant('createClosingGrant', w.projectId, bearer, { body: { writers: [appId, key.lineageId], spaceId: GONE } }), 404, '2 and 4'],
        ['the grants listed', () => grant('listClosingGrants', w.projectId, bearer), 200, '1 and 2'],
        ['a grant deleted', () => grant('deleteClosingGrant', w.projectId, bearer, { grantId }), 204, '2 and 4'],
        ['a grant deleted again', () => grant('deleteClosingGrant', w.projectId, bearer, { grantId }), 404, '2 and 4'],
    ];
    for (const [what, send, status, cost] of asked) {
        const measured = await counted(t, what, send);
        assert.deepEqual([measured.reply.status, measured.cost], [status, cost], what);
    }
    const data = await h.bearerFor(w.owner);
    for (const [operation, grantAsked] of [['createClosingGrant', { body }], ['deleteClosingGrant', { grantId }]] as const) {
        const { reply, cost } = await counted(t, `${operation} refused at its caller`, () => grant(operation, w.projectId, data, grantAsked));
        assert.deepEqual([answerOf(reply), cost], [[403, 'admin_session_required'], '1 and 2'], operation);
    }
});

test('a creation that waited on another of its operation in flight reads the grant that one made in a statement of its own, 3 statements and 6 round trips, and answers it as asked again', { timeout: 60_000 }, async (t) => {
    const w = await peopleWorld();
    const bearer = await admin(w.owner);
    const { appId, key } = await writersOf(w);
    await grant('listClosingGrants', w.projectId, bearer);
    const body = { writers: [appId, key.lineageId], spaceId: S1 };
    const operation = randomUUID();
    const grantId = `grt_${'a1'.repeat(12)}`;
    // The other creation of the operation, its row written and not committed until the request waits on it.
    const pause = await holding((tx) => tx`INSERT INTO core.closing_grants (project_id, grant_id, writers, cluster_id, granted_by, granted_at, idempotency_key_digest, request_fingerprint)
        VALUES (${w.projectId}, ${grantId}, ${body.writers}::text[], ${S1}, ${w.owner}, ${new Date(h.clock.now()).toISOString()}::timestamptz, ${idempotencyKeyDigest(operation)},
            ${operationFingerprint('createClosingGrant', [w.projectId, body.writers, null, S1])})`);
    let lost: Awaited<ReturnType<typeof counted>>;
    try {
        lost = await counted(t, 'a creation that waited', async () => {
            const pending = grant('createClosingGrant', w.projectId, bearer, { body, key: operation });
            await waitingOnLocks(t, 1, pending);
            await pause.release();
            return pending;
        });
    } finally {
        await pause.release();
    }
    assert.deepEqual([lost.reply.status, (lost.reply.body as { grantId: string }).grantId, lost.cost, h.answered.at(-1)?.outcome], [201, grantId, '3 and 6', { repeated: true }]);
    assert.equal((await grantsWritten(w.projectId)).grants?.length, 1, 'one grant, the one that won');
});

// @lesson -- red with a grant's write conditioned on its caller as the route read it (closingGrants.ts, callerAgain's admin): an
// administrator whose grant ends while the write waits for their lock gives a grant, or deletes one, after the end.
test('a creation and a deletion whose caller\'s administration ends while they wait for the caller\'s lock write nothing: the statement reads the caller again, and answers its refusal at its cost, 2 statements and 4 round trips', { timeout: 60_000 }, async (t) => {
    const w = await peopleWorld();
    const { appId, key } = await writersOf(w);
    const given = (await grant('createClosingGrant', w.projectId, await admin(w.owner), { body: { writers: [appId, key.lineageId], spaceId: S1 } })).body as { grantId: string };
    for (const [operation, asked] of [['createClosingGrant', { body: { writers: [key.lineageId, appId], spaceId: S1 } }], ['deleteClosingGrant', { grantId: given.grantId }]] as const) {
        const subject = `ending-${operation}`;
        await keys.admin(w.projectId, subject, w.owner);
        const bearer = await admin(subject);
        await grant('listClosingGrants', w.projectId, bearer);
        const before = await grantsWritten(w.projectId);
        const lock = await holding((tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', subject])}, 0))`);
        let ended: Awaited<ReturnType<typeof counted>>;
        try {
            ended = await counted(t, `${operation} whose caller ended while it waited`, async () => {
                const pending = grant(operation, w.projectId, bearer, asked);
                await waitingOnLocks(t, 1, pending);
                await h.scratch.sql`UPDATE core.project_admins SET revoked_at = greatest(now(), granted_at), revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${subject}`;
                await lock.release();
                return pending;
            });
        } finally {
            await lock.release();
        }
        assert.deepEqual([answerOf(ended.reply), ended.cost], [[403, 'not_a_member'], '2 and 4'], operation);
        assert.deepEqual(await grantsWritten(w.projectId), before, `${operation}: nothing written`);
    }
});

/** A row of core.closing_grants a write of this suite's own tries, rolled back: the constraint that refused it, or 'admitted'. */
async function grantRow(projectId: string, over: Readonly<Record<string, unknown>>): Promise<string> {
    const r = {
        grant_id: `grt_${'b2'.repeat(12)}`, writers: [`app_${'b2'.repeat(12)}`, `key_${'b2'.repeat(12)}`], type_id: null, cluster_id: S1, granted_by: 'a-granter',
        idempotency_key_digest: 'b2'.repeat(32), request_fingerprint: 'c3'.repeat(32), ...over,
    };
    const undone = new Error('undone');
    try {
        await h.scratch.sql.begin(async (tx) => {
            await tx`INSERT INTO core.closing_grants (project_id, grant_id, writers, type_id, cluster_id, granted_by, granted_at, idempotency_key_digest, request_fingerprint)
                VALUES (${projectId}, ${r.grant_id as string}, ${r.writers as string[]}::text[], ${r.type_id as string | null}, ${r.cluster_id as string | null}, ${r.granted_by as string},
                    now(), ${r.idempotency_key_digest as string}, ${r.request_fingerprint as string})`;
            throw undone;
        });
    } catch (error) {
        if (error === undone) return 'admitted';
        const constraint = (error as { constraint_name?: string }).constraint_name;
        if (constraint === undefined) throw error;
        return constraint;
    }
    return 'never';
}

// @lesson -- red with a CHECK of core.closing_grants taken out, or a key of it ON DELETE other than CASCADE: a row its writer's statement
// never writes is admitted, or a Space's row and a project's are refused at their deletion, or keep their grants.
test('a closing grant\'s row holds its form whoever writes it: its id, two to the read\'s bound of writers each once and of their grammar, one scope, a type\'s id, its granter, its operation; a Space\'s row and a project\'s take their grants with them', { timeout: 60_000 }, async () => {
    const w = await peopleWorld();
    const app = (n: number) => `app_${n.toString(16).padStart(24, '0')}`;
    assert.equal(CLOSING_GRANT_WRITERS_MOST, WRITERS_MOST, 'the read\'s own bound on writers');
    assert.equal(await grantRow(w.projectId, {}), 'admitted', 'the control');
    assert.equal(await grantRow(w.projectId, { writers: Array.from({ length: WRITERS_MOST }, (_, n) => app(n)) }), 'admitted', 'the bound');
    assert.equal(await grantRow(w.projectId, { type_id: `typ_${'0'.repeat(24)}`, cluster_id: null }), 'admitted', 'a type\'s');
    for (const [over, constraint] of [
        [{ grant_id: `grt_${'B2'.repeat(12)}` }, 'closing_grants_grant_id_chk'],
        [{ grant_id: `gr_${'b2'.repeat(12)}` }, 'closing_grants_grant_id_chk'],
        [{ writers: [app(1)] }, 'closing_grants_writers_chk'],
        [{ writers: Array.from({ length: WRITERS_MOST + 1 }, (_, n) => app(n)) }, 'closing_grants_writers_chk'],
        [{ writers: [app(1), app(1)] }, 'closing_grants_writers_chk'],
        [{ writers: [app(1), 'mine'] }, 'closing_grants_writers_chk'],
        [{ writers: [app(1), `end_${'0'.repeat(24)}`] }, 'closing_grants_writers_chk'],
        [{ writers: [app(1), `key_${'0'.repeat(25)}`] }, 'closing_grants_writers_chk'],
        [{ writers: [app(1), `key_${'0'.repeat(23)}`] }, 'closing_grants_writers_chk'],
        [{ cluster_id: null }, 'closing_grants_scope_chk'],
        [{ type_id: `typ_${'0'.repeat(24)}` }, 'closing_grants_scope_chk'],
        [{ type_id: `typ_${'0'.repeat(23)}`, cluster_id: null }, 'closing_grants_type_id_chk'],
        [{ granted_by: ' ' }, 'closing_grants_granted_by_chk'],
        [{ idempotency_key_digest: 'B2'.repeat(32) }, 'closing_grants_operation_chk'],
        [{ request_fingerprint: 'c3'.repeat(31) }, 'closing_grants_operation_chk'],
        [{ cluster_id: GONE.replace('space_', 'space_f') }, 'closing_grants_cluster_fk'],
    ] as const) {
        assert.equal(await grantRow(w.projectId, over), constraint, JSON.stringify(over).slice(0, 120));
    }
    // A Space's row and a project's, deleted as their purges' last steps delete them: their grants go with them.
    const project = projectIdOf(`cascade-${worlds}`);
    const space = spaceIdOf('cascade');
    await rows(h).project(project, w.owner);
    await rows(h).space(project, space);
    for (const [grantId, type, cluster] of [['c4', `typ_${'c4'.repeat(12)}`, null], ['c5', null, space]] as const) {
        await h.scratch.sql`INSERT INTO core.closing_grants (project_id, grant_id, writers, type_id, cluster_id, granted_by, granted_at, idempotency_key_digest, request_fingerprint)
            VALUES (${project}, ${`grt_${grantId.repeat(12)}`}, ${[app(1), app(2)]}::text[], ${type}, ${cluster}, ${w.owner}, now(), ${grantId.repeat(32)}, ${grantId.repeat(32)})`;
    }
    const held = async () => (await h.scratch.sql<Array<{ id: string }>>`SELECT grant_id AS id FROM core.closing_grants WHERE project_id = ${project} ORDER BY grant_id`).map((r) => r.id);
    const outcome = (deletion: Promise<unknown>) => deletion.then(() => 'deleted', (error: { code?: string }) => error.code ?? 'failed');
    assert.equal(await outcome(h.scratch.sql`DELETE FROM core.clusters WHERE project_id = ${project} AND cluster_id = ${space}`), 'deleted', 'the Space\'s row');
    assert.deepEqual(await held(), [`grt_${'c4'.repeat(12)}`], 'its grant gone with it, the type\'s kept');
    assert.equal(await outcome(h.scratch.sql`DELETE FROM core.projects WHERE project_id = ${project}`), 'deleted', 'the project\'s row');
    assert.deepEqual(await held(), [], 'its grant gone with it');
});
