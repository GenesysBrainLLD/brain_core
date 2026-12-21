// A project's people through the CLI and the TypeScript SDK on the real core: a person reads their own subject (`gb auth status`), an
// administrator adds and removes people by theirs under `gb --admin` -- whatever a subject holds, a space, a bar, two dashes first --, and
// anyone who administers lists them with the data plane's session, `--all` page after page; a write outside `gb --admin` refused before
// any request, and the owner's removal said as what it is. The SDK's calls and its pages the same. The closing grants the owner gives
// the project's writers, through gb in a folder whose manifest names a Space.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GenesysBrainError } from '../../packages/sdk/src/index.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld } from './testing/world.ts';

type Page = { readonly data: ReadonlyArray<Readonly<Record<string, unknown>> & { readonly subject: string }>; readonly nextCursor: string | null };

test('the people through gb: a person\'s own subject; administrators and members added, listed page after page and removed under gb --admin; a write outside it refused before any request; the owner never removed', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    const status = ok<{ kind: string; subject: string }>(await world.gb(['auth', 'status'], person), 'gb auth status');
    assert.deepEqual([status.kind, status.subject], ['session', PERSON]);
    // Outside gb --admin a write is refused before any request; a list is read with the data plane's session.
    const answered = world.h.answered.length;
    for (const args of [['administrators', 'add', 'x'], ['administrators', 'remove', 'x'], ['members', 'add', 'x'], ['members', 'remove', 'x']]) {
        const run = await world.gb(args, person);
        assert.deepEqual([run.status, (JSON.parse(run.stdout) as { code: string }).code], [3, 'admin_session_required'], args.join(' '));
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    const list = async (which: 'administrators' | 'members', ...flags: string[]) => ok<Page>(await world.gb([which, 'list', ...flags], person), `gb ${which} list`);
    assert.deepEqual((await list('administrators')).data, [{ subject: PERSON, role: 'owner', grantedBy: null, grantedAt: null }]);
    assert.deepEqual((await list('members')).data, []);

    const subjects = ['auth0|first', 'a b', 'né', '--dashes'];
    const at = new Date(world.h.clock.now()).toISOString();
    for (const [which, entry] of [['administrators', { role: 'admin', grantedBy: PERSON, grantedAt: at }], ['members', { addedBy: PERSON, addedAt: at }]] as const) {
        for (const subject of subjects) {
            const named = subject.startsWith('--') ? [`--subject=${subject}`] : [subject];
            assert.deepEqual(ok(await world.gb(['--admin', which, 'add', ...named]), `gb ${which} add`), { subject, ...entry });
        }
        assert.equal((await list(which, '--limit', '2')).data.length, 2);
        const all = (await list(which, '--all', '--limit', '1')).data.map((e) => e.subject);
        assert.deepEqual(all.filter((subject) => subject !== PERSON).sort(), [...subjects].sort(), `gb ${which} list --all`);
        assert.deepEqual(ok(await world.gb(['--admin', which, 'remove', 'a b']), `gb ${which} remove`), { removed: true });
        assert.deepEqual(ok(await world.gb(['--admin', which, 'remove', 'a b']), `gb ${which} remove, again`), { removed: false });
        assert.ok(!(await list(which, '--all')).data.some((e) => e.subject === 'a b'));
    }
    const owner = await world.gb(['--admin', 'administrators', 'remove', PERSON]);
    assert.deepEqual([owner.status, (JSON.parse(owner.stdout) as { code: string }).code], [2, 'owner_not_removable']);
    // The Space is the manifest's unless a flag names one; the rows are the project's and the Space's the command named.
    const [{ members }] = await world.h.scratch.sql<Array<{ members: number }>>`SELECT count(*)::int AS members FROM core.cluster_members
        WHERE project_id = ${projectId} AND cluster_id = ${spaceId} AND deleted_at IS NULL`;
    assert.equal(members, subjects.length - 1);
});

test('the people through the TypeScript SDK: added, listed page after page and removed under an administrator\'s session; a subject no row can hold refused with its issue, and a write with the data plane\'s session before any request', async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    assert.equal((await admin.getCurrentCredential({})).subject, PERSON);
    const subjects = ['sdk-1', 'sdk-2', 'sdk/3'];
    for (const subject of subjects) {
        assert.equal((await admin.addAdministrator({ projectId, subject })).subject, subject);
        assert.equal((await admin.addMember({ projectId, spaceId, subject })).addedBy, PERSON);
    }
    const paged: string[][] = [[], []];
    for await (const entry of admin.paginate('listAdministrators', { projectId, limit: 1 })) paged[0]!.push(String(entry.subject));
    for await (const entry of admin.paginate('listMembers', { projectId, spaceId, limit: 2 })) paged[1]!.push(String(entry.subject));
    assert.deepEqual(paged, [[PERSON, ...subjects], subjects]);
    assert.deepEqual([await admin.removeAdministrator({ projectId, subject: 'sdk-1' }), await admin.removeMember({ projectId, spaceId, subject: 'sdk-1' })], [{ removed: true }, { removed: true }]);
    assert.deepEqual([await admin.removeAdministrator({ projectId, subject: 'sdk-1' }), await admin.removeMember({ projectId, spaceId, subject: 'sdk-1' })], [{ removed: false }, { removed: false }]);
    await assert.rejects(admin.addMember({ projectId, spaceId, subject: ' ' }), (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request');
    const signedIn = await world.h.signIn(PERSON);
    const data = world.sdk({ kind: 'session', bearer: signedIn.bearer, clientKey: signedIn.key, use: 'data' });
    const answered = world.h.answered.length;
    await assert.rejects(data.addAdministrator({ projectId, subject: 'x' }), (error: unknown) => error instanceof GenesysBrainError && error.code === 'admin_session_required');
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
});

// @lesson -- red with the manifest's Space given to every member that takes one (apps/cli/src/context.ts, inputsOf): a grant of a type,
// asked in a folder whose manifest names a Space, sent a Space beside its type, which the core refuses as two scopes.
test('@lesson the closing grants through gb: one of a Space and one of a type given under gb --admin in a folder whose manifest names a Space, which fills no scope the line leaves out; listed with the data plane\'s session, deleted by the id its line names; a writer of none refused with its place; a write outside gb --admin refused before any request', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId, keyId, person } = await personMakesAgent(world);
    const [{ type }] = await world.h.scratch.sql<Array<{ type: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key,
            succession, subject)
        VALUES (${projectId}, 'closing_scope', 1, 'declared', 'A scope of a closing grant.', '[{"name": "site", "type": "string", "description": "The site.", "required": false}]',
            '[]', 'each', '[]') RETURNING type_id AS type`;
    const writers = `${appId},${keyId}`;
    const answered = world.h.answered.length;
    for (const args of [['closing-grants', 'create', '--writers', writers, '--space-id', spaceId], ['closing-grants', 'delete', `grt_${'0'.repeat(24)}`]]) {
        const run = await world.gb(args, person);
        assert.deepEqual([run.status, (JSON.parse(run.stdout) as { code: string }).code], [3, 'admin_session_required'], args.join(' '));
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    type Grant = { readonly grantId: string; readonly writers: string[]; readonly typeId: string | null; readonly spaceId: string | null };
    const ofSpace = ok<Grant>(await world.gb(['--admin', 'closing-grants', 'create', '--writers', writers, '--space-id', spaceId]), 'a grant of the Space');
    const typeRun = await world.gb(['--admin', 'closing-grants', 'create', '--writers', writers, '--type-id', type]);
    assert.equal(typeRun.status, 0, `a grant of a type: ${typeRun.stdout}`);
    const ofType = JSON.parse(typeRun.stdout) as Grant;
    assert.deepEqual([ofSpace.writers, ofSpace.spaceId, ofSpace.typeId, ofType.writers, ofType.spaceId, ofType.typeId], [[appId, keyId], spaceId, null, [appId, keyId], null, type]);
    const refused = await world.gb(['--admin', 'closing-grants', 'create', '--writers', `${appId},key_${'0'.repeat(24)}`, '--space-id', spaceId]);
    const problem = JSON.parse(refused.stdout) as { code: string; writerPositions: number[] };
    assert.deepEqual([refused.status, problem.code, problem.writerPositions], [5, 'key_not_found', [1]]);
    const listed = async () => ok<{ data: Grant[] }>(await world.gb(['closing-grants', 'list'], person), 'gb closing-grants list').data.map((g) => g.grantId).sort();
    assert.deepEqual(await listed(), [ofSpace.grantId, ofType.grantId].sort());
    ok(await world.gb(['--admin', 'closing-grants', 'delete', ofSpace.grantId]), 'gb --admin closing-grants delete');
    assert.deepEqual(await listed(), [ofType.grantId]);
});
