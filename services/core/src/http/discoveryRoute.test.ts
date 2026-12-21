// The discovery of the workspaces, GET /v1/projects, through the real boundary on the harness's public listener: what it is held to --
//   - one statement, never N+1: two round trips warm, whether the subject sees one project or thirty;
//   - the projects the session's subject owns, holds a live grant in, or is a member of through a live membership of a live Space, each
//     with its role -- admin by a live grant alone, so that a member whose grant was revoked is a member --, and who administers it
//     rebuilt from the owner and the live grants, another subject's revoked grant not among them; never a project tombstoned, one whose
//     grant was revoked, one it reaches through a tombstoned Space or a deleted membership row alone, or another's;
//   - the keyset page, LIMIT n + 1: the cursor the route wrote takes the next page, the last says none; a cursor it never wrote, 400;
//   - either session, its use any; no live session, or another key's proof, 401.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { cursorAfter, readCursor } from './discoveryRoute.ts';
import { refusal, rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
const SUBJECT = 'discoverer';
const A_OWNED = projectIdOf('a-owned');
const B_GRANTED = projectIdOf('b-granted');
const C_MEMBER = projectIdOf('c-member');
const D_GONE_SPACE = projectIdOf('d-gone-space');
const E_REVOKED = projectIdOf('e-revoked');
const F_TOMBSTONED = projectIdOf('f-tombstoned');
const G_STRANGER = projectIdOf('g-stranger');
const H_ALL = projectIdOf('h-all');
const I_MEMBERSHIP_DELETED = projectIdOf('i-membership');

before(async () => {
    h = await startHarness({ relay: {} });
    const world = rows(h);
    const sql = h.scratch.sql;
    // Owned; administered by a live grant; a member of a live Space; the others the subject does not see.
    await world.project(A_OWNED, SUBJECT);
    await world.project(B_GRANTED, 'owner-b');
    await world.user(SUBJECT);
    await world.user('admin-b2');
    await world.user('former-b');
    await sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${B_GRANTED}, ${SUBJECT}, 'owner-b'), (${B_GRANTED}, 'admin-b2', 'owner-b')`;
    // Another subject's grant, revoked, in a project the subject sees: not among who administers it.
    await sql`INSERT INTO core.project_admins (project_id, subject, granted_by, revoked_at, revoked_by) VALUES (${B_GRANTED}, 'former-b', 'owner-b', now(), 'owner-b')`;
    await world.project(C_MEMBER, 'owner-c');
    await world.space(C_MEMBER, 'live-space');
    await world.member(C_MEMBER, 'live-space', SUBJECT);
    // The subject's own grant, revoked, where it is a member: its role member, and not among who administers it.
    await sql`INSERT INTO core.project_admins (project_id, subject, granted_by, revoked_at, revoked_by) VALUES (${C_MEMBER}, ${SUBJECT}, 'owner-c', now(), 'owner-c')`;
    await world.project(D_GONE_SPACE, 'owner-d');
    await world.space(D_GONE_SPACE, 'gone-space');
    await world.member(D_GONE_SPACE, 'gone-space', SUBJECT);
    await sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${D_GONE_SPACE}`;
    await world.project(E_REVOKED, 'owner-e');
    await sql`INSERT INTO core.project_admins (project_id, subject, granted_by, revoked_at, revoked_by) VALUES (${E_REVOKED}, ${SUBJECT}, 'owner-e', now(), 'owner-e')`;
    await world.project(F_TOMBSTONED, SUBJECT);
    await sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${F_TOMBSTONED}`;
    await world.project(G_STRANGER, 'owner-g');
    // A project the subject owns and administers by a grant too, and is a member of: owner, once.
    await world.project(H_ALL, SUBJECT);
    await sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${H_ALL}, ${SUBJECT}, ${SUBJECT})`;
    await world.space(H_ALL, 'space-h');
    await world.member(H_ALL, 'space-h', SUBJECT);
    // A membership row deleted, of a live Space: the project it alone reached is not listed.
    await world.project(I_MEMBERSHIP_DELETED, 'owner-i');
    await world.space(I_MEMBERSHIP_DELETED, 'space-i');
    await world.member(I_MEMBERSHIP_DELETED, 'space-i', SUBJECT);
    await sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = 'owner-i' WHERE project_id = ${I_MEMBERSHIP_DELETED} AND subject = ${SUBJECT}`;
});
after(async () => { await h?.close(); });

const discover = (bearer: string, query = '', init: Parameters<Harness['request']>[2] = {}) => h.request('GET', `/v1/projects${query}`, { headers: { authorization: `Bearer ${bearer}` }, ...init });

type Listed = { readonly projectId: string; readonly role: string; readonly administrators: readonly string[]; readonly ownerId: string; readonly name: string; readonly status: string; readonly createdAt: string };

// @lesson -- red with a discovery that counts a revoked grant among who administers a project, makes a revoked grant's holder admin, or
// lists a project reached through a deleted membership row: the world holds each.
test('the projects the subject owns, administers by a live grant, or is a member of through a live Space, each with its role and who administers it, a revoked grant, the subject\'s or another\'s, counted in neither; none tombstoned, revoked, reached through a tombstoned Space or a deleted membership row alone, or another\'s', async () => {
    const { bearer } = await h.signIn(SUBJECT);
    const answer = await discover(bearer);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const page = answer.body as { data: Listed[]; nextCursor: string | null };
    assert.deepEqual(page.data.map((p) => [p.projectId, p.role, p.administrators]), [
        [A_OWNED, 'owner', [SUBJECT]],
        // former-b's revoked grant is not among them.
        [B_GRANTED, 'admin', ['owner-b', 'admin-b2', SUBJECT]],
        // The subject's revoked grant: a member, and not among them.
        [C_MEMBER, 'member', ['owner-c']],
        [H_ALL, 'owner', [SUBJECT]],
        // And not I_MEMBERSHIP_DELETED, which a deleted membership row alone reached.
    ]);
    assert.equal(page.nextCursor, null);
    const [first] = page.data;
    assert.deepEqual({ ...first, createdAt: '' }, { projectId: A_OWNED, name: 'A project', role: 'owner', status: 'active', ownerId: SUBJECT, administrators: [SUBJECT], recordExtraction: true, masking: { version: 0, off: [] }, createdAt: '' });
    // Another subject sees its own alone; a subject who sees nothing, an empty page.
    const stranger = await h.signIn('owner-g');
    assert.deepEqual(((await discover(stranger.bearer)).body as { data: Listed[] }).data.map((p) => p.projectId), [G_STRANGER]);
    const nobody = await h.signIn('nobody-at-all');
    assert.deepEqual((await discover(nobody.bearer)).body, { data: [], nextCursor: null });
    // A project's masking profile as its row holds it, one its administrators set.
    await h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['city']::text[], masking_version = 5 WHERE project_id = ${B_GRANTED}`;
    try {
        const listed = ((await discover(bearer)).body as { data: Array<Listed & { readonly masking: unknown }> }).data;
        assert.deepEqual(listed.find((p) => p.projectId === B_GRANTED)?.masking, { version: 5, off: ['city'] });
    } finally {
        await h.scratch.sql`UPDATE core.projects SET masking_off = '{}', masking_version = 0 WHERE project_id = ${B_GRANTED}`;
    }
});

test('the keyset page: LIMIT n + 1, the cursor the route wrote takes the next page and the last says none; a cursor it never wrote is 400, invalid_cursor', async () => {
    const { bearer } = await h.signIn(SUBJECT, { use: 'admin' });
    const first = (await discover(bearer, '?limit=2')).body as { data: Listed[]; nextCursor: string | null };
    assert.deepEqual(first.data.map((p) => p.projectId), [A_OWNED, B_GRANTED]);
    assert.equal(first.nextCursor, cursorAfter(B_GRANTED));
    const second = (await discover(bearer, `?limit=2&cursor=${first.nextCursor}`)).body as { data: Listed[]; nextCursor: string | null };
    assert.deepEqual(second.data.map((p) => p.projectId), [C_MEMBER, H_ALL]);
    assert.equal(second.nextCursor, null, 'no project past the page: none');
    const exact = (await discover(bearer, '?limit=4')).body as { data: Listed[]; nextCursor: string | null };
    assert.equal(exact.data.length, 4);
    assert.equal(exact.nextCursor, null, 'a page that holds the last project says none');
    for (const cursor of [B_GRANTED, Buffer.from(`p2:${B_GRANTED}`).toString('base64url'), Buffer.from('p1:_prj').toString('base64url'), `${cursorAfter(B_GRANTED)}=`]) {
        const answer = await discover(bearer, `?cursor=${encodeURIComponent(cursor)}`);
        assert.equal(answer.status, 400, cursor);
        assert.deepEqual(answer.body, refusal('invalid_request', { issues: [{ in: 'query', name: 'cursor', code: 'invalid_cursor' }] }), cursor);
    }
    assert.equal(readCursor(cursorAfter(A_OWNED)), A_OWNED);
});

test('no live session, an ended one, or another key\'s proof: 401; no proof, 401 client_proof_missing', async () => {
    const { bearer } = await h.signIn(SUBJECT);
    const other = await h.signIn('owner-g');
    assert.deepEqual((await discover(bearer, '', { proof: { key: other.key } })).body, refusal('unauthorized'));
    assert.deepEqual((await discover(bearer, '', { proof: false })).body, refusal('client_proof_missing'));
    assert.deepEqual((await h.request('GET', '/v1/projects')).body, refusal('unauthorized'));
    await h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE subject = ${SUBJECT}`;
    assert.deepEqual((await discover(bearer)).body, refusal('unauthorized'));
});

test('one statement, never N+1: two round trips warm, whether the subject sees one project or thirty, its grants and Spaces among them', async (t: TestContext) => {
    const relay = h.relay!;
    const sql = h.scratch.sql;
    const one = await h.signIn('one-project');
    await rows(h).project('prj-one', 'one-project');
    const many = await h.signIn('thirty-projects');
    for (let i = 0; i < 30; i++) {
        const id = `prj-many-${String(i).padStart(2, '0')}`;
        await rows(h).project(id, i % 3 === 0 ? 'thirty-projects' : `owner-${i}`);
        if (i % 3 === 1) await sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${id}, 'thirty-projects', ${`owner-${i}`})`;
        if (i % 3 === 2) {
            await rows(h).space(id, 's');
            await rows(h).member(id, 's', 'thirty-projects');
        }
    }
    const measure = async (bearer: string, query: string) => {
        await discover(bearer, query);
        const before = relay.counts().roundTrips;
        h.log.clear();
        const answer = await discover(bearer, query);
        return { roundTrips: relay.counts().roundTrips - before, statements: h.log.statements().length, listed: (answer.body as { data: unknown[] }).data.length };
    };
    const small = await measure(one.bearer, '');
    const large = await measure(many.bearer, '?limit=100');
    t.diagnostic(JSON.stringify({ small, large }));
    assert.deepEqual(small, { roundTrips: 2, statements: 1, listed: 1 });
    assert.deepEqual(large, { roundTrips: 2, statements: 1, listed: 30 });
});
