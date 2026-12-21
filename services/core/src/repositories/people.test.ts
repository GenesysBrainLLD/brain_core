// The people of a project, on Postgres. @lesson: who may read and write in a Space, a member a person, one row a subject and a Space, a removal
// its tombstone: the read gate and the write's decision, each on the facts its own statement reads, under a session, under a key, and
// again at a write's commit. The lists (people.ts), each a page of its entries with its caller beside, and the adds: what each caller is
// answered and what is written, the audit line with the row and never alone; an add asked again, after a removal, and two at once in both
// orders; the subject kept as it is given. The conditions an add carries on its caller are secondDoors.test.ts's, the routes' refusals and
// their counts http/peopleRoutes.test.ts's. An order is forced by a row this suite holds and seen in pg_locks, never timed. Needs a server,
// as the other suites here (testing/scratchDatabase.ts).

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { sql, type SQL } from 'drizzle-orm';
import { decideRequestRead, decideSpaceWrite, type SpaceReadCaller, type SpaceReadFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import type { SessionProof, SessionUse } from '../session/ports.ts';
import { SESSION_KEY, boundClient } from '../session/testing/boundClient.ts';
import { PostgresSessionStore, subjectLock } from './authenticationSessions.ts';
import {
    addAdministrator, addMember, listAdministrators, listMembers, PeopleStoreFailure, POSITION, readGrant, readMembership,
} from './people.ts';
import { readSearchFactsUnderApiKey, readSearchFactsUnderSession, type SearchCarry, type ProjectReadFacts } from './spaceReadFacts.ts';
import { readSealedIngestFacts, readSealedIngestFactsUnderApiKey } from './sealedIngestFacts.ts';
import { readSpaceWriteFacts, readSpaceWriteFactsOfKeys } from './spaceWriteFacts.ts';
import { apiKeyWorld, type WrittenKey } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
const AT = Date.UTC(2026, 10, 24, 12, 0, 0);
const READ_AT = AT + 1_000;

before(async () => {
    s = await createScratchDatabase();
    await membersWorld();
});
after(async () => { await s?.drop(); });

let worlds = 0;

/** A project of its own with two Spaces: its owner, an administrator by a grant, a member of `s1` and a stranger. */
async function peopleWorld() {
    const n = ++worlds;
    const w = { projectId: `prj-people-${n}`, owner: `owner-${n}`, admin: `admin-${n}`, member: `member-${n}`, stranger: `stranger-${n}` };
    const world = searchWorld(s);
    await world.project(w.projectId, w.owner);
    for (const space of ['s1', 's2']) await world.space(w.projectId, space);
    await apiKeyWorld(s).admin(w.projectId, w.admin, w.owner);
    await world.member(w.projectId, 's1', w.member);
    await world.user(w.stranger);
    return w;
}

/** A session of `subject` and `use`, written as the session layer writes one, and the proof of its key at READ_AT. */
async function session(subject: string, use: SessionUse = 'admin'): Promise<SessionProof> {
    const tokenHash = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    await new PostgresSessionStore(s.db).forSubject(subject, 'mint', (tx) => tx.insert({ use, key: SESSION_KEY, tokenHash, createdAt: new Date(AT), expiresAt: new Date(AT + 600_000) }));
    return { tokenHash, at: READ_AT, thumbprint: SESSION_KEY.thumbprint };
}

/** What a write of this suite could have written, each row's version with it: an add that writes nothing leaves every one as it was. */
async function written(projectId: string) {
    const [row] = await s.sql`SELECT
        (SELECT count(*)::int FROM core.users) AS users,
        (SELECT json_agg(json_build_array(subject, granted_by, granted_at, revoked_at, revoked_by, xmin::text) ORDER BY subject) FROM core.project_admins WHERE project_id = ${projectId}) AS grants,
        (SELECT json_agg(json_build_array(cluster_id, subject, added_by, added_at, deleted_at, deleted_by, xmin::text) ORDER BY cluster_id, subject) FROM core.cluster_members WHERE project_id = ${projectId}) AS members,
        (SELECT json_agg(json_build_array(actor_kind, actor_id, action, target_collection, target_doc_path) ORDER BY occurred_at, target_doc_path) FROM core.audit_logs WHERE project_id = ${projectId}) AS audit`;
    return row as { users: number; grants: unknown[][] | null; members: unknown[][] | null; audit: string[][] | null };
}

const grantRow = async (projectId: string, subject: string) => (await s.sql<{ granted_by: string; granted_at: Date; revoked_at: Date | null; revoked_by: string | null }[]>`
    SELECT granted_by, granted_at, revoked_at, revoked_by FROM core.project_admins WHERE project_id = ${projectId} AND subject = ${subject}`)[0];
const memberRow = async (projectId: string, spaceId: string, subject: string) => (await s.sql<{ added_by: string; added_at: Date; deleted_at: Date | null; deleted_by: string | null }[]>`
    SELECT added_by, added_at, deleted_at, deleted_by FROM core.cluster_members WHERE project_id = ${projectId} AND cluster_id = ${spaceId} AND subject = ${subject}`)[0];

/** A removal's tombstone as SQL, an hour after AT. */
const ENDED = new Date(AT + 3_600_000);
const endGrant = (projectId: string, subject: string) => s.sql`UPDATE core.project_admins SET granted_at = ${new Date(AT)}, revoked_at = ${ENDED}, revoked_by = 'who-removed' WHERE project_id = ${projectId} AND subject = ${subject}`;
const endMembership = (projectId: string, spaceId: string, subject: string) => s.sql`UPDATE core.cluster_members SET deleted_at = ${ENDED}, deleted_by = 'who-removed'
    WHERE project_id = ${projectId} AND cluster_id = ${spaceId} AND subject = ${subject}`;

// ------------------------------------------------------------------------------------------------------------- the adds

test('an administrator added by the owner, and by an administrator: the account of a person who never signed in, the grant with who and when, its audit line; asked again the row that is there, nothing written', async () => {
    const w = await peopleWorld();
    for (const by of [w.owner, w.admin]) {
        const proof = await session(by);
        const person = `added-by-${by}`;
        const added = await addAdministrator(s.db, proof, w.projectId, person, READ_AT);
        assert.deepEqual(added.administrator, { subject: person, role: 'admin', grantedBy: by, grantedAt: new Date(READ_AT) });
        const row = await written(w.projectId);
        assert.deepEqual(row.audit?.at(-1), ['subject', by, 'administrator_added', 'project_admins', `project_admins:${person}`]);
        // Asked again, by another: the first's who and when, every row's version as it was.
        const again = await addAdministrator(s.db, await session(w.owner), w.projectId, person, READ_AT + 60_000);
        assert.deepEqual(again.administrator, added.administrator);
        assert.deepEqual(await written(w.projectId), row);
    }
});

test('a member added by the owner, and by an administrator: the account, the membership with who and when, its audit line; asked again the row that is there, nothing written; the other Space of the project untouched', async () => {
    const w = await peopleWorld();
    for (const by of [w.owner, w.admin]) {
        const person = `member-added-by-${by}`;
        const added = await addMember(s.db, await session(by), w.projectId, 's1', person, READ_AT);
        assert.deepEqual([added.space, added.member], [true, { subject: person, addedBy: by, addedAt: new Date(READ_AT) }]);
        const row = await written(w.projectId);
        assert.deepEqual(row.audit?.at(-1), ['subject', by, 'member_added', 'cluster_members', `cluster_members:s1:${person}`]);
        const again = await addMember(s.db, await session(w.owner), w.projectId, 's1', person, READ_AT + 60_000);
        assert.deepEqual(again.member, added.member);
        assert.deepEqual(await written(w.projectId), row);
        assert.equal(await memberRow(w.projectId, 's2', person), undefined);
    }
});

test('an add after a removal is a grant of its own, with who and when, its tombstone cleared, audited again, the project\'s and the person\'s alone; the account written once', async () => {
    const w = await peopleWorld();
    const proof = await session(w.owner);
    await addAdministrator(s.db, proof, w.projectId, 'again', READ_AT);
    await endGrant(w.projectId, 'again');
    // Removed from another project too, where nobody adds them again; and another person removed from this one.
    const other = await peopleWorld();
    await addAdministrator(s.db, await session(other.owner), other.projectId, 'again', READ_AT);
    await endGrant(other.projectId, 'again');
    await addAdministrator(s.db, proof, w.projectId, 'stays-out', READ_AT);
    await endGrant(w.projectId, 'stays-out');
    const users = (await written(w.projectId)).users;
    const given = await addAdministrator(s.db, await session(w.admin), w.projectId, 'again', READ_AT + 7_200_000);
    assert.deepEqual(given.administrator, { subject: 'again', role: 'admin', grantedBy: w.admin, grantedAt: new Date(READ_AT + 7_200_000) });
    assert.deepEqual({ ...await grantRow(w.projectId, 'again') }, { granted_by: w.admin, granted_at: new Date(READ_AT + 7_200_000), revoked_at: null, revoked_by: null });
    await addMember(s.db, proof, w.projectId, 's1', 'again', READ_AT);
    await endMembership(w.projectId, 's1', 'again');
    const added = await addMember(s.db, await session(w.admin), w.projectId, 's1', 'again', READ_AT + 7_200_000);
    assert.deepEqual(added.member, { subject: 'again', addedBy: w.admin, addedAt: new Date(READ_AT + 7_200_000) });
    assert.deepEqual({ ...await memberRow(w.projectId, 's1', 'again') }, { added_by: w.admin, added_at: new Date(READ_AT + 7_200_000), deleted_at: null, deleted_by: null });
    for (const [project, subject] of [[other.projectId, 'again'], [w.projectId, 'stays-out']] as const) assert.deepEqual((await grantRow(project, subject))?.revoked_at, ENDED, `${subject}: still ended`);
    const row = await written(w.projectId);
    assert.deepEqual([row.users, row.audit?.map((line) => line[2])], [users, ['administrator_added', 'administrator_added', 'administrator_added', 'member_added', 'member_added']]);
});

test('an add of the owner answers the owner\'s entry and writes nothing, with no grant of the owner\'s own among the rows or one ended; the owner may be added to a Space', async () => {
    const w = await peopleWorld();
    const proof = await session(w.admin);
    for (const there of ['no grant of theirs', 'one ended'] as const) {
        if (there === 'one ended') await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by, granted_at, revoked_at, revoked_by) VALUES (${w.projectId}, ${w.owner}, 'before', ${new Date(AT)}, ${ENDED}, 'before')`;
        const before = await written(w.projectId);
        assert.deepEqual((await addAdministrator(s.db, proof, w.projectId, w.owner, READ_AT)).administrator, { subject: w.owner, role: 'owner', grantedBy: null, grantedAt: null }, there);
        assert.deepEqual(await written(w.projectId), before, there);
    }
    assert.deepEqual((await addMember(s.db, proof, w.projectId, 's1', w.owner, READ_AT)).member, { subject: w.owner, addedBy: w.admin, addedAt: new Date(READ_AT) });
});

test('a Space that is not there, tombstoned, or another project\'s: no member, no account and no audit line written; the control, the Space live', async () => {
    const w = await peopleWorld();
    const other = await peopleWorld();
    const world = searchWorld(s);
    await world.space(other.projectId, 'theirs');
    await world.space(w.projectId, 'gone');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = 'gone'`;
    const proof = await session(w.owner);
    const before = await written(w.projectId);
    for (const space of ['never', 'gone', 'theirs']) {
        const added = await addMember(s.db, proof, w.projectId, space, 'nobody-yet', READ_AT);
        assert.deepEqual([added.space, added.member], [false, null], space);
    }
    assert.deepEqual(await written(w.projectId), before);
    assert.equal((await addMember(s.db, proof, w.projectId, 's1', 'nobody-yet', READ_AT)).space, true);
});

test('each caller that may not: the owner\'s and an administrator\'s data session, a member, a stranger, another key\'s proof, a session revoked: nothing written, neither account nor audit line', async () => {
    const w = await peopleWorld();
    const revoked = await session(w.owner);
    await s.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${revoked.tokenHash}`;
    const callers: Array<[string, SessionProof]> = [
        ['the owner\'s data session', await session(w.owner, 'data')], ['an administrator\'s data session', await session(w.admin, 'data')],
        ['a member', await session(w.member)], ['a stranger', await session(w.stranger)],
        ['another key\'s proof', { ...await session(w.owner), thumbprint: boundClient().thumbprint }], ['a session revoked', revoked],
    ];
    const before = await written(w.projectId);
    for (const [what, proof] of callers) {
        assert.equal((await addAdministrator(s.db, proof, w.projectId, 'never-written', READ_AT)).administrator, null, what);
        assert.equal((await addMember(s.db, proof, w.projectId, 's1', 'never-written', READ_AT)).member, null, what);
    }
    assert.deepEqual(await written(w.projectId), before);
    // The control, in the same run.
    const proof = await session(w.owner);
    assert.notEqual((await addAdministrator(s.db, proof, w.projectId, 'never-written', READ_AT)).administrator, null);
    assert.notEqual((await addMember(s.db, proof, w.projectId, 's1', 'never-written', READ_AT)).member, null);
});

test('a subject is kept as it is given: a slash, a bar, a percent sign, a quote, white space, letters past ASCII, the longest a row holds', async () => {
    const w = await peopleWorld();
    const proof = await session(w.owner);
    const subjects = ['auth0|62f1', 'a/b/c', '100%', "o'brien", ' padded ', 'Zoë 東京 \u{1F98A}', '日', 'é'.repeat(1_024), 'x'.repeat(2_048), '"; DROP TABLE core.users; --'];
    for (const subject of subjects) {
        assert.equal((await addAdministrator(s.db, proof, w.projectId, subject, READ_AT)).administrator?.subject, subject);
        assert.equal((await addMember(s.db, proof, w.projectId, 's2', subject, READ_AT)).member?.subject, subject);
    }
    const listed = await listMembers(s.db, proof, w.projectId, 's2', null, 100);
    assert.deepEqual(listed.entries.map((m) => m.subject).sort(), [...subjects].sort());
});

// ------------------------------------------------------------------------------------------------------------- two at once

/** A transaction of the suite's that holds what `statement` locks until released. */
async function holding(statement: (tx: typeof s.sql) => Promise<unknown>): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = s.sql.begin(async (tx) => {
        await statement(tx as unknown as typeof s.sql);
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

/** Resolves once `n` backends of the scratch database wait on a lock; rejects if `unless` settles first, or the test runs out of time. */
const waiting = (t: TestContext, n: number, unless: Promise<unknown>, what: string) => heldWaitsReach(t, s.sql, s.name, n, what, unless);

for (const [first, second] of [['owner', 'admin'], ['admin', 'owner']] as const) {
    for (const there of ['never there', 'removed'] as const) {
        test(`two adds of an administrator at once, the ${first}'s first, the person ${there}: one grant, the first's; the second waits for it, writes nothing, and its read after it answers the first's`, { timeout: 30_000 }, async (t) => {
            const w = await peopleWorld();
            const proofs = { owner: await session(w.owner), admin: await session(w.admin) };
            const person = `raced-${first}-${there.replace(' ', '-')}`;
            if (there === 'removed') {
                await addAdministrator(s.db, proofs.owner, w.projectId, person, AT);
                await endGrant(w.projectId, person);
            }
            const before = (await written(w.projectId)).audit?.length ?? 0;
            // The first paused at its audit line's key on the project, its grant written and not committed; the second waits on that grant.
            const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${w.projectId} FOR UPDATE`);
            let won: ReturnType<typeof addAdministrator>;
            let lost: ReturnType<typeof addAdministrator>;
            try {
                won = addAdministrator(s.db, proofs[first], w.projectId, person, READ_AT);
                await waiting(t, 1, won, 'the first add');
                lost = addAdministrator(s.db, proofs[second], w.projectId, person, READ_AT + 60_000);
                await waiting(t, 2, lost, 'the second add');
            } finally {
                await pause.release();
            }
            const entry = { subject: person, role: 'admin', grantedBy: w[first], grantedAt: there === 'removed' ? ENDED : new Date(READ_AT) };
            assert.deepEqual([(await won).administrator, (await lost).administrator], [entry, null], 'the second\'s snapshot holds no grant in force, and it wrote none');
            assert.deepEqual((await readGrant(s.db, proofs[second], w.projectId, person)).administrator, entry);
            assert.deepEqual([(await grantRow(w.projectId, person))?.granted_by, (await written(w.projectId)).audit?.length], [w[first], before + 1]);
        });

        test(`two adds of a member at once, the ${first}'s first, the person ${there}: one membership, the first's; the second waits for it, writes nothing, and its read after it answers the first's`, { timeout: 30_000 }, async (t) => {
            const w = await peopleWorld();
            const proofs = { owner: await session(w.owner), admin: await session(w.admin) };
            const person = `raced-${first}-${there.replace(' ', '-')}`;
            if (there === 'removed') {
                await addMember(s.db, proofs.owner, w.projectId, 's1', person, AT);
                await endMembership(w.projectId, 's1', person);
            }
            const before = (await written(w.projectId)).audit?.length ?? 0;
            const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${w.projectId} FOR UPDATE`);
            let won: ReturnType<typeof addMember>;
            let lost: ReturnType<typeof addMember>;
            try {
                won = addMember(s.db, proofs[first], w.projectId, 's1', person, READ_AT);
                await waiting(t, 1, won, 'the first add');
                lost = addMember(s.db, proofs[second], w.projectId, 's1', person, READ_AT + 60_000);
                await waiting(t, 2, lost, 'the second add');
            } finally {
                await pause.release();
            }
            const entry = { subject: person, addedBy: w[first], addedAt: new Date(READ_AT) };
            assert.deepEqual([(await won).member, (await lost).member], [entry, null], 'the second\'s snapshot holds no membership in force, and it wrote none');
            assert.deepEqual((await readMembership(s.db, proofs[second], w.projectId, 's1', person)).member, entry);
            assert.deepEqual([(await memberRow(w.projectId, 's1', person))?.added_by, (await written(w.projectId)).audit?.length], [w[first], before + 1]);
        });
    }
}

test('the read after a lost race is the administration\'s: a member and a stranger read no grant and no membership by it; one ended since is read; none of a Space that is not there, or tombstoned', async () => {
    const w = await peopleWorld();
    for (const caller of [w.member, w.stranger]) {
        const proof = await session(caller);
        assert.equal((await readGrant(s.db, proof, w.projectId, w.admin)).administrator, null, caller);
        const read = await readMembership(s.db, proof, w.projectId, 's1', w.member);
        assert.deepEqual([read.space, read.member], [false, null], caller);
    }
    const proof = await session(w.owner, 'data');
    assert.equal((await readGrant(s.db, proof, w.projectId, w.admin)).administrator?.grantedBy, w.owner);
    assert.equal((await readMembership(s.db, proof, w.projectId, 's1', w.member)).member?.addedBy, w.owner);
    // Ended since: the entry the add lost the race to, which its own snapshot did not hold.
    await endGrant(w.projectId, w.admin);
    await endMembership(w.projectId, 's1', w.member);
    assert.equal((await readGrant(s.db, proof, w.projectId, w.admin)).administrator?.grantedBy, w.owner);
    assert.equal((await readMembership(s.db, proof, w.projectId, 's1', w.member)).member?.addedBy, w.owner);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = 's1'`;
    for (const space of ['never', 's1']) {
        const absent = await readMembership(s.db, proof, w.projectId, space, w.member);
        assert.deepEqual([absent.space, absent.member], [false, null], space);
    }
});

test('the lock a write takes of its caller is the one their transactions take, whatever their subject holds: quotes, a backslash, controls, letters past ASCII', async () => {
    const taken = async (lock: SQL, subject: string) => s.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT ${lock} FROM (SELECT ${subject}::pg_catalog.text AS subject) AS c`);
        const locks = await tx.execute<{ key: string }>(sql`SELECT classid || ' ' || objid || ' ' || mode AS key FROM pg_catalog.pg_locks WHERE locktype = 'advisory' AND pid = pg_catalog.pg_backend_pid()`);
        return locks.map((held) => held.key);
    });
    const subjects = ['plain', 'auth0|5f7c', `"quoted" 'too'`, 'back\\slash \\n', Array.from({ length: 31 }, (_, n) => String.fromCharCode(n + 1)).join(''), `${String.fromCharCode(0x7f, 0x2028, 0x2029)}/`, 'né日本😀', ' '];
    const seen = new Set<unknown>();
    for (const subject of subjects) {
        for (const lock of ['mint', 'revoke'] as const) {
            const held = await taken(subjectLock(subject, lock), subject);
            assert.deepEqual([held.length, await taken(subjectLock(sql.raw('c.subject'), lock), subject)], [1, held], JSON.stringify(subject));
            seen.add(held[0]!.split(' ').slice(0, 2).join(' '));
        }
    }
    assert.equal(seen.size, subjects.length, 'the control: each subject has a key of its own');
});

// ------------------------------------------------------------------------------------------------------------- the lists

/** Every page of a list, `limit` entries at a time, from its first. */
async function pages<T>(page: (after: string | null) => Promise<{ readonly entries: readonly T[]; readonly last: string | null; readonly more: boolean; readonly known: boolean }>): Promise<T[][]> {
    const out: T[][] = [];
    for (let after: string | null = null; ;) {
        assert.ok(out.length < 100, 'the pages end');
        const read = await page(after);
        assert.equal(read.known, true);
        out.push([...read.entries]);
        if (!read.more) return out;
        assert.match(read.last ?? '', POSITION);
        after = read.last;
    }
}

test('who administers a project: the owner, then each live grant by its subject with who and when, each once, page after page; a grant ended, another project\'s and a grant of the owner\'s own are none', async () => {
    const w = await peopleWorld();
    const other = await peopleWorld();
    const proof = await session(w.owner, 'data');
    const granting = await session(w.owner);
    for (const subject of ['person-b', 'person-a', 'person-z', 'ended']) await addAdministrator(s.db, granting, w.projectId, subject, READ_AT);
    await addAdministrator(s.db, await session(other.owner), other.projectId, 'elsewhere', READ_AT);
    await endGrant(w.projectId, 'ended');
    await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${w.projectId}, ${w.owner}, 'before')`;
    const [{ granted_at: grantedAt }] = await s.sql<[{ granted_at: Date }]>`SELECT granted_at FROM core.project_admins WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
    const want = [
        { subject: w.owner, role: 'owner', grantedBy: null, grantedAt: null },
        { subject: w.admin, role: 'admin', grantedBy: w.owner, grantedAt },
        { subject: 'person-a', role: 'admin', grantedBy: w.owner, grantedAt: new Date(READ_AT) },
        { subject: 'person-b', role: 'admin', grantedBy: w.owner, grantedAt: new Date(READ_AT) },
        { subject: 'person-z', role: 'admin', grantedBy: w.owner, grantedAt: new Date(READ_AT) },
    ];
    for (const limit of [1, 2, 3, 4, 5, 100]) {
        const read = await pages((after) => listAdministrators(s.db, proof, w.projectId, after, limit));
        assert.deepEqual(read.flat(), want, `${limit} a page`);
        assert.deepEqual(read.map((p) => p.length), Array.from({ length: Math.ceil(5 / limit) }, (_, i) => Math.min(limit, 5 - i * limit)), `${limit} a page`);
    }
});

test('a Space\'s members: each live one by the subject with who and when, each once, page after page; a tombstone, another Space\'s, and another project\'s Space of the same id are none', async () => {
    const w = await peopleWorld();
    const other = await peopleWorld();
    const adding = await session(w.owner);
    for (const subject of ['b-person', 'a-person', 'z-person', 'ended']) await addMember(s.db, adding, w.projectId, 's2', subject, READ_AT);
    await endMembership(w.projectId, 's2', 'ended');
    await addMember(s.db, await session(other.owner), other.projectId, 's2', 'elsewhere', READ_AT);
    const proof = await session(w.admin, 'data');
    const want = ['a-person', 'b-person', 'z-person'].map((subject) => ({ subject, addedBy: w.owner, addedAt: new Date(READ_AT) }));
    for (const limit of [1, 2, 3, 100]) {
        const read = await pages((after) => listMembers(s.db, proof, w.projectId, 's2', after, limit));
        assert.deepEqual(read.flat(), want, `${limit} a page`);
        assert.deepEqual(read.map((p) => p.length), Array.from({ length: Math.ceil(3 / limit) }, (_, i) => Math.min(limit, 3 - i * limit)), `${limit} a page`);
    }
    const empty = await listMembers(s.db, proof, w.projectId, 'never', null, 10);
    assert.deepEqual([empty.space, empty.entries], [false, []]);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = 's2'`;
    const gone = await listMembers(s.db, proof, w.projectId, 's2', null, 10);
    assert.deepEqual([gone.space, gone.entries], [false, []], 'a Space tombstoned lists nobody');
});

test('a person added and one removed between two pages: the next page starts past the last entry shown, one removed since among them, and misses and repeats none that stayed', async () => {
    const w = await peopleWorld();
    const proof = await session(w.owner);
    for (const subject of ['c', 'e', 'g', 'i']) {
        await addAdministrator(s.db, proof, w.projectId, subject, READ_AT);
        await addMember(s.db, proof, w.projectId, 's2', subject, READ_AT);
    }
    const administrators = await listAdministrators(s.db, proof, w.projectId, null, 4);
    const members = await listMembers(s.db, proof, w.projectId, 's2', null, 2);
    assert.deepEqual([administrators.entries.map((e) => e.subject), members.entries.map((e) => e.subject)], [[w.owner, w.admin, 'c', 'e'], ['c', 'e']]);
    // The last one shown removed, one added before it, one after, and one not shown yet removed.
    for (const subject of ['d', 'h']) {
        await addAdministrator(s.db, proof, w.projectId, subject, READ_AT);
        await addMember(s.db, proof, w.projectId, 's2', subject, READ_AT);
    }
    for (const subject of ['e', 'g']) {
        await endGrant(w.projectId, subject);
        await endMembership(w.projectId, 's2', subject);
    }
    const nextAdministrators = await listAdministrators(s.db, proof, w.projectId, administrators.last, 4);
    const nextMembers = await listMembers(s.db, proof, w.projectId, 's2', members.last, 2);
    assert.deepEqual([nextAdministrators.known, nextAdministrators.entries.map((e) => e.subject), nextMembers.known, nextMembers.entries.map((e) => e.subject)],
        [true, ['h', 'i'], true, ['h', 'i']]);
});

test('a position the list does not hold is known for none: another list\'s, or a digest of nobody; and a caller that administers nothing is shown nobody', async () => {
    const w = await peopleWorld();
    const other = await peopleWorld();
    const proof = await session(w.owner);
    await addMember(s.db, await session(other.owner), other.projectId, 's1', 'elsewhere-alone', READ_AT);
    const elsewhere = await listMembers(s.db, await session(other.owner), other.projectId, 's1', null, 1);
    for (const position of [elsewhere.last, 'f'.repeat(64)]) {
        assert.equal((await listAdministrators(s.db, proof, w.projectId, position, 10)).known, false);
        assert.equal((await listMembers(s.db, proof, w.projectId, 's1', position, 10)).known, false);
    }
    for (const caller of [w.member, w.stranger, other.owner]) {
        const theirs = await session(caller);
        const administrators = await listAdministrators(s.db, theirs, w.projectId, null, 10);
        const members = await listMembers(s.db, theirs, w.projectId, 's1', null, 10);
        assert.deepEqual([administrators.entries, administrators.more, members.space, members.entries, members.more], [[], false, false, [], false], caller);
    }
});

test('a failed statement is a PeopleStoreFailure with its code, and its message names no subject', async () => {
    const bare = await createScratchDatabase({ install: false });
    const proof: SessionProof = { tokenHash: bearerSecretHash(`gbs_${mintBearerSecret()}`), at: AT, thumbprint: SESSION_KEY.thumbprint };
    const secret = 'subject-who-must-not-be-logged';
    try {
        for (const failing of [
            () => listAdministrators(bare.db, proof, 'prj', null, 10), () => addAdministrator(bare.db, proof, 'prj', secret, AT), () => readGrant(bare.db, proof, 'prj', secret),
            () => listMembers(bare.db, proof, 'prj', 's1', null, 10), () => addMember(bare.db, proof, 'prj', 's1', secret, AT), () => readMembership(bare.db, proof, 'prj', 's1', secret),
        ]) {
            await assert.rejects(failing, (error: unknown) => {
                assert.ok(error instanceof PeopleStoreFailure, String(error));
                assert.deepEqual([error.code, error.message.includes(secret), (error as { cause?: unknown }).cause], ['42P01', false, undefined]);
                return true;
            });
        }
    } finally {
        await bare.drop();
    }
});

// ------------------------------------------------------------------------------------------------- who may read and write

const PRJ = 'prj-persons';
const ELSEWHERE = 'prj-persons-elsewhere';
const OWNER = 'owner-persons';
let key: WrittenKey;

/** A project whose people tell the membership's conditions apart: a member of another Space, one of a Space of that name elsewhere, the subject of a grant taken. */
async function membersWorld(): Promise<void> {
    const world = searchWorld(s);
    const keys = apiKeyWorld(s);
    for (const [project, owner] of [[PRJ, OWNER], [ELSEWHERE, 'owner-elsewhere']] as const) {
        await world.project(project, owner);
        for (const space of ['s1', 's2']) await world.space(project, space);
    }
    for (const subject of ['member', 'removed', 'again']) await world.member(PRJ, 's1', subject);
    await world.member(PRJ, 's2', 'another-space');
    await world.member(ELSEWHERE, 's1', 'another-project');
    await world.user('stranger');
    const removed = (subject: string) => s.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = ${OWNER} WHERE project_id = ${PRJ} AND cluster_id = 's1' AND subject = ${subject}`;
    await removed('removed');
    await removed('again');
    await s.sql`UPDATE core.cluster_members SET deleted_at = NULL, deleted_by = NULL, added_at = now() WHERE project_id = ${PRJ} AND subject = 'again'`;
    await keys.admin(PRJ, 'administrator', OWNER);
    await keys.admin(PRJ, 'former', OWNER);
    await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${PRJ} AND subject = 'former'`;
    key = await keys.key({ projectId: PRJ, appId: await keys.app(PRJ), heldBy: OWNER, spaceIds: ['s1'], operations: ['ingest', 'search'], createdAt: new Date(AT) });
}

/** What each decision says: `admitted`, or its refusal; the read gate's, and the write's at its admission and at its commit. */
type Said = { readonly request: string; readonly write: string; readonly commit: string };

/** The read gate's word on `facts`, for `caller` in the Space s1 and for what it reads. */
function gates(read: { readonly facts: ProjectReadFacts; readonly carry: SearchCarry }, caller: SpaceReadCaller): Pick<Said, 'request'> {
    const { projectId, subject, project } = read.facts;
    assert.ok(project !== null);
    const facts: SpaceReadFacts = { projectId, subject, project, spaces: read.carry.view.spaces.map((space) => space.facts).filter((space) => space.spaceId === 's1') };
    const asked = { projectId: PRJ, caller, spaceIds: ['s1'], ...(caller.kind === 'api_key' ? { operation: 'search' as const } : {}) };
    const word = (d: ReturnType<typeof decideRequestRead>) => (d.admitted ? 'admitted' : d.reason);
    return { request: word(decideRequestRead(facts, asked)) };
}

const scope = { projectId: PRJ, clusterId: 's1' };
const word = (d: ReturnType<typeof decideSpaceWrite>) => (d.allowed ? 'admitted' : d.reason);

async function saidOf(subject: string): Promise<Said> {
    const proof = await session(subject, 'data');
    const read = await readSearchFactsUnderSession(s.db, { projectId: PRJ }, proof);
    const write = await readSealedIngestFacts(s.db, scope, { ...proof, thumbprint: null }, 'e'.repeat(64));
    assert.ok(read.session !== null && write.session !== null);
    const atCommit = await s.db.transaction((tx) => readSpaceWriteFacts(tx, scope, subject, true));
    return {
        ...gates(read, { kind: 'subject', subject }),
        write: word(decideSpaceWrite(write.facts, { suppliedEpoch: 0 })), commit: word(decideSpaceWrite(atCommit, { suppliedEpoch: 0 })),
    };
}

const ADMITTED: Said = { request: 'admitted', write: 'admitted', commit: 'admitted' };
const REFUSED: Said = { request: 'not_a_member', write: 'not_a_member', commit: 'not_a_member' };

for (const [subject, what, want] of [
    [OWNER, 'the owner, a member of no Space', ADMITTED],
    ['administrator', 'an administrator by a live grant, a member of no Space', ADMITTED],
    ['member', 'a member of the Space', ADMITTED],
    ['again', 'a member removed and added again', ADMITTED],
    ['removed', 'a member removed: its tombstone makes no member', REFUSED],
    ['stranger', 'a stranger, the Space holding other members', REFUSED],
    ['another-space', 'a member of another Space of the project', REFUSED],
    ['another-project', 'a member of a Space of the same id in another project', REFUSED],
    ['former', 'the subject of a grant taken', REFUSED],
] as const) {
    test(`the read gate and the write's decision, at its admission and at its commit: ${what}`, async () => {
        assert.deepEqual(await saidOf(subject), want);
    });
}

test('the read gate and the write\'s decision for a key of the Space: the gate admits it, its write admitted and committed; a key acts in nobody\'s name', async () => {
    const proof = key.proof(AT + 1_000);
    const read = await readSearchFactsUnderApiKey(s.db, { projectId: PRJ }, proof);
    const write = await readSealedIngestFactsUnderApiKey(s.db, scope, proof, 'e'.repeat(64));
    assert.ok(read.key !== null && write.key !== null);
    const caller = { kind: 'api_key' as const, projectId: read.key.projectId, spaceIds: read.key.spaceIds, readSpaceIds: read.key.readSpaceIds, operations: read.key.operations };
    const atCommit = await s.db.transaction((tx) => readSpaceWriteFactsOfKeys(tx, scope, [key.keyId], () => AT + 1_000));
    const held = atCommit.keys.get(key.keyId);
    assert.ok(held?.holds === true);
    const asked = { suppliedEpoch: 0, projectId: PRJ, spaceId: 's1' };
    assert.deepEqual({
        ...gates(read, caller), write: word(decideSpaceWrite(write.facts, { ...asked, caller })), commit: word(decideSpaceWrite(atCommit.facts, { ...asked, caller: held.caller })),
    }, { request: 'admitted', write: 'admitted', commit: 'admitted' });
    assert.deepEqual([read.facts.subject, write.facts.subjectIsClusterMember, atCommit.facts.subjectIsClusterMember], [null, false, false]);
});

test('a membership is one row a person and a Space: a second is refused by its key, and a member is an account that exists', async () => {
    await assert.rejects(s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PRJ}, 's1', 'member', ${OWNER})`, { code: '23505', constraint_name: 'cluster_members_pk' });
    await assert.rejects(s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PRJ}, 's1', 'no-account', ${OWNER})`, { code: '23503', constraint_name: 'cluster_members_subject_fk' });
    await assert.rejects(s.sql`DELETE FROM core.users WHERE subject = 'member'`, { code: '23503', constraint_name: 'cluster_members_subject_fk' });
});
