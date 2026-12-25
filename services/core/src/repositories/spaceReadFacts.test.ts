// The first statements as Postgres answers them: each fact -- the project, its reader's ownership and grant, the candidates with their
// membership, their live row and their epoch -- against rows written to cross it, and generated worlds against a model of the rows, for a session
// and an edge credential; the request's gate admitting on them through a rekey and an access rotation as in a settled Space; a key's own
// Spaces, in their order; the catalog's names and its part's generation; none under a credential that does not hold; one statement whatever
// the project's Spaces, its text and its parameters the same, no Space among them. Needs a server (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { decideRequestRead, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import type { SessionProof } from '../session/ports.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import {
    SpaceReadFactsFailure, readEdgeSearchFacts, readSearchFactsUnderApiKey, readSearchFactsUnderSession, readSpacesUnderApiKey, readSpacesUnderSession, type ProjectReadFacts,
    type ViewCandidates,
} from './spaceReadFacts.ts';
import { apiKeyWorld, type WrittenKey } from './testing/apiKeyWorld.ts';
import { readSealedIngestFacts, readSealedIngestFactsUnderApiKey, replacedSpaceOf } from './sealedIngestFacts.ts';
import { readEdgeAdmission } from './edgeAdmission.ts';
import { gateCandidates, gateOf } from './spaceCandidates.ts';
import { insertEdgeChild } from './testing/edgeCredentials.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
/** A second after T0: the instant every proof here holds at. */
const AT = T0 + 1_000;

/** Rolls a transaction back once its body has run, carrying the body's value out. */
class RolledBack<T> extends Error {
    readonly value: T;
    constructor(value: T) {
        super('rolled back');
        this.value = value;
    }
}

/** Runs `body` in a transaction that is always rolled back, so each case finds the database as installed. */
async function inRolledBack<T>(body: (tx: Executor) => Promise<T>): Promise<T> {
    try {
        await s.db.transaction(async (tx) => { throw new RolledBack(await body(tx)); });
    } catch (error) {
        if (error instanceof RolledBack) return error.value as T;
        throw error;
    }
    throw new Error('the transaction was not rolled back');
}

// ------------------------------------------------------------------------------------------------- a world and its rows

type World = {
    projects: Array<{
        projectId: string; owner: string; status: 'active' | 'inactive' | 'suspended' | 'read_only'; tombstoned: boolean; incarnationId: string;
        grants: Array<{ subject: string; revoked: boolean }>;
        spaces: Array<{ spaceId: string; state: 'active' | 'rekeying'; accessRekey: boolean; epoch: number; tombstoned: boolean }>;
        memberships: Array<{ spaceId: string; subject: string; tombstoned: boolean }>;
    }>;
};

const SUBJECTS = ['owner-1', 'owner-2', 'admin', 'member', 'outsider'] as const;

/** Writes a world's rows through `tx`: every subject an account. */
async function write(tx: Executor, world: World, subjects: readonly string[] = SUBJECTS): Promise<void> {
    for (const subject of subjects) await tx.execute(sql`INSERT INTO core.users (subject) VALUES (${subject})`);
    for (const p of world.projects) {
        await tx.execute(sql`INSERT INTO core.projects (project_id, incarnation_id, owner_id, project_name, status, deleted_at)
            VALUES (${p.projectId}, ${p.incarnationId}::uuid, ${p.owner}, 'A project', ${p.status}, ${p.tombstoned ? sql`now()` : null})`);
        for (const g of p.grants) {
            await tx.execute(sql`INSERT INTO core.project_admins (project_id, subject, granted_by, granted_at, revoked_at, revoked_by)
                VALUES (${p.projectId}, ${g.subject}, ${p.owner}, now() - interval '1 day', ${g.revoked ? sql`now()` : null}, ${g.revoked ? p.owner : null})`);
        }
        for (const sp of p.spaces) {
            await tx.execute(sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, state, access_rekey, current_epoch, deleted_at)
                VALUES (${p.projectId}, ${sp.spaceId}, 'A Space', ${sp.state}, ${sp.accessRekey}, ${sp.epoch}, ${sp.tombstoned ? sql`now()` : null})`);
        }
        for (const m of p.memberships) {
            await tx.execute(sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by, deleted_at, deleted_by)
                VALUES (${p.projectId}, ${m.spaceId}, ${m.subject}, ${p.owner}, ${m.tombstoned ? sql`now()` : null}, ${m.tombstoned ? p.owner : null})`);
        }
    }
}

/** What a first statement reads, the generations aside: the project's facts, and each candidate as `id, member, live, epoch`. */
type Read = { readonly facts: ProjectReadFacts; readonly candidates: ReadonlyArray<readonly [string, boolean, boolean, number | null]> };

const readOf = (facts: ProjectReadFacts, view: ViewCandidates): Read => ({
    facts, candidates: view.spaces.map((c) => [c.facts.spaceId, c.facts.subjectIsMember, c.facts.live, c.currentEpoch] as const),
});

/** What the statement must read for `subject`, off the world by its own rules: the model it is held to. */
function expected(world: World, projectId: string, subject: string): Read {
    const p = world.projects.find((x) => x.projectId === projectId && !x.tombstoned);
    if (p === undefined) return { facts: { projectId, subject, project: null }, candidates: [] };
    return {
        facts: {
            projectId, subject,
            project: {
                status: p.status, incarnationId: p.incarnationId, subjectIsOwner: p.owner === subject,
                subjectIsAdministrator: p.grants.some((g) => g.subject === subject && !g.revoked),
            },
        },
        candidates: p.spaces.filter((space) => !space.tombstoned).sort((a, b) => (a.spaceId < b.spaceId ? -1 : 1)).map((space) => [
            space.spaceId, p.memberships.some((m) => m.spaceId === space.spaceId && m.subject === subject && !m.tombstoned), true, space.epoch,
        ]),
    };
}

/** What it must read for a key of `spaceIds`: no subject's fact, and the key's Spaces in their order, one gone, or of no project, read as none. */
function expectedOfKey(world: World, projectId: string, spaceIds: readonly string[]): Read {
    const p = world.projects.find((x) => x.projectId === projectId && !x.tombstoned);
    return {
        facts: { projectId, subject: null, project: p === undefined ? null : { status: p.status, incarnationId: p.incarnationId, subjectIsOwner: false, subjectIsAdministrator: false } },
        candidates: spaceIds.map((spaceId) => {
            const space = p?.spaces.find((x) => x.spaceId === spaceId && !x.tombstoned);
            return [spaceId, false, space !== undefined, space?.epoch ?? null] as const;
        }),
    };
}

/** A session of `subject`, live at AT, and its proof. */
async function signedIn(db: Executor, subject: string, over: { readonly expiresAt?: Date } = {}): Promise<SessionProof & { readonly sessionId: string }> {
    const tokenHash = bearerSecretHash(mintBearerSecret());
    const sessionId = await new PostgresSessionStore(db).forSubject(subject, 'mint', (tx) => tx.insert({
        use: 'data', key: SESSION_KEY, tokenHash, createdAt: new Date(T0), expiresAt: over.expiresAt ?? new Date(T0 + 3_600_000),
    }));
    return { tokenHash, at: AT, thumbprint: null, sessionId };
}

/** What the statement under a session reads, and the session's own columns held to the session made. */
async function underSession(db: Executor, projectId: string, subject: string, proof: SessionProof & { readonly sessionId: string }): Promise<Read> {
    const read = await readSearchFactsUnderSession(db, { projectId }, proof);
    assert.ok(read.session !== null);
    assert.deepEqual([read.session.sessionId, read.session.subject, read.session.use, read.session.key?.profile], [proof.sessionId, subject, 'data', 'bound']);
    return readOf(read.facts, read.carry.view);
}

/** What the statement at the edge reads for a child of the session `mother` is. */
async function atTheEdge(db: Executor, projectId: string, subject: string, mother: string): Promise<Read> {
    const tokenHash = bearerSecretHash(`gbe_${mintBearerSecret()}`);
    await insertEdgeChild(db, mother, { tokenHash, subject, createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
    const read = await readEdgeSearchFacts(db, { projectId }, { tokenHash, at: AT, audience: 'edge-rest' });
    assert.ok(read.credential !== null);
    assert.deepEqual([read.credential.subject, read.credential.audience], [subject, 'edge-rest']);
    return readOf(read.facts, read.carry.view);
}

// ------------------------------------------------------------------------------------------------- each fact, crossed

/** One project, two decoys around it, and every fact the statement projects set one way somewhere. */
const CROSSED: World = {
    projects: [
        {
            projectId: 'prj-a', owner: 'owner-1', status: 'active', tombstoned: false,
            incarnationId: '00000000-0000-4000-8000-00000000000a',
            grants: [{ subject: 'admin', revoked: false }, { subject: 'outsider', revoked: true }],
            spaces: [
                { spaceId: 'settled', state: 'active', accessRekey: false, epoch: 7, tombstoned: false },
                { spaceId: 'rekeying', state: 'rekeying', accessRekey: false, epoch: 1, tombstoned: false },
                { spaceId: 'rotating', state: 'rekeying', accessRekey: true, epoch: 2, tombstoned: false },
                { spaceId: 'buried', state: 'active', accessRekey: false, epoch: 0, tombstoned: true },
            ],
            memberships: [
                { spaceId: 'settled', subject: 'member', tombstoned: false },
                // Another person's row in the Space changes nothing, tombstoned or live.
                { spaceId: 'settled', subject: 'outsider', tombstoned: true },
                { spaceId: 'rotating', subject: 'admin', tombstoned: false },
                { spaceId: 'rekeying', subject: 'member', tombstoned: false },
                // Tombstoned: no membership.
                { spaceId: 'rotating', subject: 'member', tombstoned: true },
                // A live membership in a tombstoned Space: the subject is a member of a Space that is not there.
                { spaceId: 'buried', subject: 'member', tombstoned: false },
            ],
        },
        {
            // The same Space ids in another project, every fact set: nothing of it may leak into prj-a's facts.
            projectId: 'prj-b', owner: 'member', status: 'suspended', tombstoned: false,
            incarnationId: '00000000-0000-4000-8000-00000000000b',
            grants: [{ subject: 'outsider', revoked: false }],
            spaces: [
                { spaceId: 'settled', state: 'active', accessRekey: true, epoch: 0, tombstoned: false },
                { spaceId: 'ghost', state: 'active', accessRekey: false, epoch: 0, tombstoned: false },
            ],
            memberships: [{ spaceId: 'ghost', subject: 'outsider', tombstoned: false }, { spaceId: 'settled', subject: 'outsider', tombstoned: false }],
        },
        {
            projectId: 'prj-gone', owner: 'owner-2', status: 'active', tombstoned: true,
            incarnationId: '00000000-0000-4000-8000-00000000000c',
            grants: [{ subject: 'admin', revoked: false }],
            spaces: [{ spaceId: 'settled', state: 'active', accessRekey: false, epoch: 0, tombstoned: false }],
            memberships: [{ spaceId: 'settled', subject: 'member', tombstoned: false }],
        },
    ],
};

test('each fact, for each subject, under a session and at the edge, as the model reads it off the rows; spelled out once', async () => {
    const got = await inRolledBack(async (tx) => {
        await write(tx, CROSSED);
        const out: Array<readonly [string, Read, Read]> = [];
        for (const subject of SUBJECTS) {
            const proof = await signedIn(tx, subject);
            out.push([subject, await underSession(tx, 'prj-a', subject, proof), await atTheEdge(tx, 'prj-a', subject, proof.sessionId)]);
        }
        return out;
    });
    for (const [subject, session, edge] of got) {
        assert.deepEqual(session, expected(CROSSED, 'prj-a', subject), subject);
        assert.deepEqual(edge, session, `${subject}, at the edge`);
    }
    // So that a model wrong in the same way as the statement is seen too: a tombstoned membership is none, and so is a tombstoned Space.
    assert.deepEqual(got.find(([subject]) => subject === 'member')?.[1], {
        facts: {
            projectId: 'prj-a', subject: 'member',
            project: { status: 'active', incarnationId: '00000000-0000-4000-8000-00000000000a', subjectIsOwner: false, subjectIsAdministrator: false },
        },
        candidates: [['rekeying', true, true, 1], ['rotating', false, true, 2], ['settled', true, true, 7]],
    });
    const projectOf = (subject: string) => got.find(([s]) => s === subject)?.[1].facts.project;
    assert.equal(projectOf('owner-1')?.subjectIsOwner, true);
    assert.equal(projectOf('admin')?.subjectIsAdministrator, true);
    assert.equal(projectOf('outsider')?.subjectIsAdministrator, false, 'a revoked grant is no grant');
});

/** The request's gate on every candidate a first statement read, for `caller`: a key's for a search. */
function decidedOn(read: { readonly facts: ProjectReadFacts; readonly carry: { readonly view: ViewCandidates } }, caller: SpaceReadCaller) {
    const { projectId, subject, project } = read.facts;
    const spaces = read.carry.view.spaces.map((c) => c.facts);
    return decideRequestRead(project === null ? { projectId, subject, project } : { projectId, subject, project, spaces },
        { projectId, caller, spaceIds: spaces.map((space) => space.spaceId), ...(caller.kind === 'api_key' ? { operation: 'search' as const } : {}) });
}

// @lesson -- red with a Space's row read as none where it is live, mid-rekey or mid-rotation (spaceCandidates.ts, candidatesColumn, its
// presence): the request's gate refused its reader there, space_not_found, as it refuses a Space that is gone.
test('@lesson the request\'s gate admits its reader in a Space mid-rekey and one mid-rotation as in a settled one, on the facts a session, the edge and a key read: their rows read live, none of their state carried', async () => {
    const admitted = (...clusterIds: string[]) => ({ admitted: true, scope: { projectId: 'prj-a', clusterIds } });
    const got = await inRolledBack(async (tx) => {
        await write(tx, CROSSED);
        const [admin, member] = [await signedIn(tx, 'admin'), await signedIn(tx, 'member')];
        const tokenHash = bearerSecretHash(`gbe_${mintBearerSecret()}`);
        await insertEdgeChild(tx, admin.sessionId, { tokenHash, subject: 'admin', createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
        const [underAdmin, underMember, edge] = [await readSearchFactsUnderSession(tx, { projectId: 'prj-a' }, admin), await readSearchFactsUnderSession(tx, { projectId: 'prj-a' }, member),
            await readEdgeSearchFacts(tx, { projectId: 'prj-a' }, { tokenHash, at: AT, audience: 'edge-rest' })];
        assert.ok(underAdmin.session !== null && underMember.session !== null && edge.credential !== null);
        return [decidedOn(underAdmin, { kind: 'subject', subject: 'admin' }), decidedOn(underMember, { kind: 'subject', subject: 'member' }), decidedOn(edge, { kind: 'subject', subject: 'admin' })];
    });
    assert.deepEqual(got, [admitted('rekeying', 'rotating', 'settled'), { admitted: false, reason: 'not_a_member', spaceIds: ['rotating'] }, admitted('rekeying', 'rotating', 'settled')],
        'an administrator in every Space; a member refused only where her membership is tombstoned');
    const world: World = { projects: [{
        projectId: 'prj-standing', owner: 'TEST-owner', status: 'active', tombstoned: false, incarnationId: '00000000-0000-4000-8000-000000000030', grants: [], memberships: [],
        spaces: [
            { spaceId: 'rekeying', state: 'rekeying', accessRekey: false, epoch: 1, tombstoned: false }, { spaceId: 'rotating', state: 'rekeying', accessRekey: true, epoch: 2, tombstoned: false },
            { spaceId: 'settled', state: 'active', accessRekey: false, epoch: 0, tombstoned: false },
        ],
    }] };
    try {
        await s.sql`INSERT INTO core.users (subject) VALUES ('TEST-owner')`;
        await write(s.db, world, []);
        const key = await keyOf(['rekeying', 'settled'], 'prj-standing', ['rotating']);
        const read = await readSearchFactsUnderApiKey(s.db, { projectId: 'prj-standing' }, key.proof(AT));
        assert.ok(read.key !== null);
        const caller: SpaceReadCaller = { kind: 'api_key', projectId: 'prj-standing', spaceIds: ['rekeying', 'settled'], readSpaceIds: ['rotating'], operations: ['search'] };
        assert.deepEqual(decidedOn(read, caller), { admitted: true, scope: { projectId: 'prj-standing', clusterIds: ['rekeying', 'settled', 'rotating'] } }, 'a key in its two cones');
    } finally {
        await s.sql`DELETE FROM core.projects WHERE project_id = 'prj-standing'`;
        await s.sql`DELETE FROM core.users WHERE subject IN ('TEST-owner', 'TEST-holder')`;
    }
});

test('a project that is absent or tombstoned is no row, and nothing else is read for it; another\'s status and incarnation come back as stored', async () => {
    const got = await inRolledBack(async (tx) => {
        await write(tx, CROSSED);
        const [member, outsider] = [await signedIn(tx, 'member'), await signedIn(tx, 'outsider')];
        return [await underSession(tx, 'prj-gone', 'member', member), await underSession(tx, 'prj-none', 'member', member), await atTheEdge(tx, 'prj-none', 'member', member.sessionId),
            await underSession(tx, 'prj-b', 'outsider', outsider)];
    });
    const none = (projectId: string): Read => ({ facts: { projectId, subject: 'member', project: null }, candidates: [] });
    assert.deepEqual(got.slice(0, 3), [none('prj-gone'), none('prj-none'), none('prj-none')]);
    assert.deepEqual(got[3].facts.project, { status: 'suspended', incarnationId: '00000000-0000-4000-8000-00000000000b', subjectIsOwner: false, subjectIsAdministrator: true });
});

// @lesson -- red with the search's carry reading no masking profile, or another project's (spaceReadFacts.ts, searchCarryColumns): a question
// and a turn masked under every category whatever the project's administrators switched off; red with it read where the statement reads
// no project; or with its categories read in the row's order (maskingProfile.ts, profileOf): a row holding them otherwise refusing searches.
test('@lesson the search\'s carry holds the project\'s masking profile as its row holds it, its categories in their order, under a session and at the edge; a project of none set, version 0 and nothing off', async () => {
    const got = await inRolledBack(async (tx) => {
        await write(tx, CROSSED);
        await tx.execute(sql`UPDATE core.projects SET masking_off = ARRAY['city', 'person']::text[], masking_version = 3 WHERE project_id = 'prj-b'`);
        const [member, outsider] = [await signedIn(tx, 'member'), await signedIn(tx, 'outsider')];
        const profileOf = async (read: Promise<unknown>) => ((await read) as { readonly carry: { readonly maskingProfile: unknown } }).carry.maskingProfile;
        const tokenHash = bearerSecretHash(`gbe_${mintBearerSecret()}`);
        await insertEdgeChild(tx, outsider.sessionId, { tokenHash, subject: 'outsider', createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
        return [await profileOf(readSearchFactsUnderSession(tx, { projectId: 'prj-b' }, outsider)),
            await profileOf(readEdgeSearchFacts(tx, { projectId: 'prj-b' }, { tokenHash, at: AT, audience: 'edge-rest' })),
            await profileOf(readSearchFactsUnderSession(tx, { projectId: 'prj-a' }, member))];
    });
    assert.deepEqual(got, [{ version: 3, off: ['person', 'city'] }, { version: 3, off: ['person', 'city'] }, { version: 0, off: [] }]);
});

/** A key of prj-x's app, for `spaceIds` and reading others' rows in `readSpaceIds`, held by its administrator, as the issuance writes one. */
async function keyOf(spaceIds: readonly string[], projectId: string, readSpaceIds: readonly string[] = []): Promise<WrittenKey> {
    const keys = apiKeyWorld(s);
    await keys.admin(projectId, 'TEST-holder', 'TEST-owner');
    return keys.key({ projectId, appId: await keys.app(projectId), heldBy: 'TEST-holder', spaceIds, readSpaceIds, operations: ['search'], createdAt: new Date(T0) });
}

test('under a key: its own Spaces in their order, one gone and one absent read as none, no subject\'s fact though its holder administers; in another project, that project\'s Spaces of the ids, and none of a project that is gone', async () => {
    const world: World = {
        projects: ['prj-key', 'prj-key-other', 'prj-key-gone'].map((projectId, n) => ({
            projectId, owner: 'TEST-owner', status: 'active' as const, tombstoned: n === 2, incarnationId: `00000000-0000-4000-8000-00000000001${n}`, grants: [],
            spaces: [
                { spaceId: 'a', state: 'rekeying' as const, accessRekey: true, epoch: 3 + n, tombstoned: false }, { spaceId: 'b', state: 'active' as const, accessRekey: false, epoch: 0, tombstoned: n === 0 },
                { spaceId: 'unheld', state: 'active' as const, accessRekey: false, epoch: 1, tombstoned: false },
            ],
            memberships: [],
        })),
    };
    try {
        await s.sql`INSERT INTO core.users (subject) VALUES ('TEST-owner')`;
        await write(s.db, world, []);
        const spaceIds = ['b', 'a', 'absent'];
        const key = await keyOf(spaceIds, 'prj-key');
        for (const projectId of ['prj-key', 'prj-key-other', 'prj-key-gone', 'prj-none']) {
            const read = await readSearchFactsUnderApiKey(s.db, { projectId }, key.proof(AT));
            assert.ok(read.key !== null);
            assert.deepEqual([read.key.keyId, [...read.key.spaceIds], read.clientKey.thumbprint], [key.keyId, spaceIds, key.proof(AT).thumbprint]);
            assert.deepEqual(readOf(read.facts, read.carry.view), expectedOfKey(world, projectId, spaceIds), projectId);
        }
        assert.deepEqual(await readSearchFactsUnderApiKey(s.db, { projectId: 'prj-key' }, { ...key.proof(AT), thumbprint: 'A'.repeat(43) }), { key: null, reason: 'client_proof_invalid' });
        assert.deepEqual(await readSearchFactsUnderApiKey(s.db, { projectId: 'prj-key' }, { ...key.proof(AT), tokenHash: bearerSecretHash(mintBearerSecret()) }), { key: null, reason: 'no_live_key' });
    } finally {
        await s.sql`DELETE FROM core.projects WHERE project_id IN ('prj-key', 'prj-key-other', 'prj-key-gone')`;
        await s.sql`DELETE FROM core.users WHERE subject IN ('TEST-owner', 'TEST-holder')`;
    }
});

// @lesson -- red with the read cone left out of the candidates, with a Space of both cones read twice (candidatesColumn), and with a Space
// gone read as live in the list's candidates (spaceFactsOf).
test('@lesson under a key of two cones: its write cone\'s Spaces, then its read cone\'s, a Space of both once in its first place, one gone and one absent read as none, in the one statement and the Spaces\' list alike', async () => {
    const world: World = {
        projects: [{
            projectId: 'prj-cones', owner: 'TEST-owner', status: 'active' as const, tombstoned: false, incarnationId: '00000000-0000-4000-8000-000000000020', grants: [],
            spaces: [
                { spaceId: 'a', state: 'active' as const, accessRekey: false, epoch: 1, tombstoned: false }, { spaceId: 'b', state: 'active' as const, accessRekey: false, epoch: 0, tombstoned: true },
                { spaceId: 'c', state: 'rekeying' as const, accessRekey: false, epoch: 2, tombstoned: false },
            ],
            memberships: [],
        }],
    };
    try {
        await s.sql`INSERT INTO core.users (subject) VALUES ('TEST-owner')`;
        await write(s.db, world, []);
        const key = await keyOf(['a', 'b'], 'prj-cones', ['c', 'a', 'absent', 'b']);
        const read = await readSearchFactsUnderApiKey(s.db, { projectId: 'prj-cones' }, key.proof(AT));
        assert.ok(read.key !== null);
        assert.deepEqual([[...read.key.spaceIds], [...read.key.readSpaceIds]], [['a', 'b'], ['c', 'a', 'absent', 'b']]);
        assert.deepEqual(readOf(read.facts, read.carry.view), expectedOfKey(world, 'prj-cones', ['a', 'b', 'c', 'absent']));
        const listed = await readSpacesUnderApiKey(s.db, { projectId: 'prj-cones' }, key.proof(AT));
        assert.ok(listed.key !== null);
        assert.deepEqual(listed.spaces.map((c) => [c.facts.spaceId, c.facts.live]), [['a', true], ['b', false], ['c', true], ['absent', false]]);
    } finally {
        await s.sql`DELETE FROM core.projects WHERE project_id = 'prj-cones'`;
        await s.sql`DELETE FROM core.users WHERE subject IN ('TEST-owner', 'TEST-holder')`;
    }
});

// @lesson -- red with a write's candidates read in every Space of its reader (spaceCandidates.ts, `only`; sealedIngestFacts.ts, replacedSpaceOf):
// its first statement read every Space's facts for one memory, and the admission's ticket named another Space than the memory's.
test('@lesson a write that names a memory it replaces reads its writer\'s candidate of that memory\'s Space alone: a subject\'s of every Space, a key\'s of its cones; of a memory none holds, none', async () => {
    const DOC = `doc_${'1'.repeat(32)}`;
    const world: World = { projects: [{
        projectId: 'p-rep', owner: 'owner-1', status: 'active', tombstoned: false, incarnationId: '00000000-0000-4000-8000-00000000c0de', grants: [],
        spaces: ['s1', 's2', 's3'].map((spaceId) => ({ spaceId, state: 'active' as const, accessRekey: false, epoch: 0, tombstoned: false })),
        memberships: ['s1', 's2', 's3'].map((spaceId) => ({ spaceId, subject: 'member', tombstoned: false })),
    }] };
    const read = await inRolledBack(async (tx) => {
        await write(tx, world);
        await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
            VALUES ('p-rep', 's2', ${DOC}, 'subject', 'member', ${`mem_${'1'.repeat(32)}`}, 1)`);
        const project = sql`${'p-rep'}::pg_catalog.text`;
        const of = async (reader: Parameters<typeof gateCandidates>[1], document: string) => {
            const [row] = await tx.select({ list: gateCandidates(tx, reader, project, replacedSpaceOf(tx, project, document)) }).from(sql`(SELECT 1) AS one`);
            return gateOf(row?.list ?? null).map((c) => [c.facts.spaceId, c.facts.subjectIsMember]);
        };
        const cones = (list: string) => sql.raw(`'{${list}}'::pg_catalog.text[]`);
        return {
            subject: await of({ subject: sql`${'member'}::pg_catalog.text` }, DOC),
            reaching: await of({ keySpaces: cones('s1'), keyReadSpaces: cones('s2') }, DOC),
            short: await of({ keySpaces: cones('s1,s3'), keyReadSpaces: cones('') }, DOC),
            none: await of({ subject: sql`${'member'}::pg_catalog.text` }, `doc_${'2'.repeat(32)}`),
        };
    });
    assert.deepEqual(read, { subject: [['s2', true]], reaching: [['s2', false]], short: [], none: [] });
});

// @lesson -- red with a write's candidate read with its Space's name (spaceCandidates.ts, candidatesColumn, a write's form): the first
// statement of a write that names a memory it replaces read that Space's name, under a session, a key and at the edge, and answered it to none.
test('@lesson a write that names a memory it replaces reads its writer\'s candidate of that memory\'s Space with no name, under a session, a key and at the edge; the Spaces\' list reads the names it shows', async () => {
    const PRJ = 'prj-rep-name';
    const DOC = `doc_${'3'.repeat(32)}`;
    const world: World = { projects: [{
        projectId: PRJ, owner: 'TEST-owner', status: 'active', tombstoned: false, incarnationId: '00000000-0000-4000-8000-00000000c0df', grants: [],
        spaces: ['s1', 's2'].map((spaceId) => ({ spaceId, state: 'active' as const, accessRekey: false, epoch: 0, tombstoned: false })),
        memberships: ['s1', 's2'].map((spaceId) => ({ spaceId, subject: 'TEST-member', tombstoned: false })),
    }] };
    const { sent, client, db } = recording();
    try {
        await write(s.db, world, ['TEST-owner', 'TEST-member']);
        await s.db.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
            VALUES (${PRJ}, 's2', ${DOC}, 'subject', 'TEST-member', ${`mem_${'3'.repeat(32)}`}, 1)`);
        const proof = await signedIn(s.db, 'TEST-member');
        const key = await keyOf(['s1'], PRJ, ['s2']);
        const child = bearerSecretHash(`gbe_${mintBearerSecret()}`);
        await insertEdgeChild(s.db, proof.sessionId, { tokenHash: child, subject: 'TEST-member', createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
        const scope = { projectId: PRJ, clusterId: 's1' };
        // What a read answered, and whether the one statement it sent reads the Spaces, and their names.
        const read = async <T extends object>(call: () => Promise<T>) => {
            sent.length = 0;
            const answer = await call();
            const [text, ...more] = sent.map((x) => x.text).filter((x) => !/pg_catalog\.pg_type/.test(x));
            assert.deepEqual(more, [], 'one statement');
            return { answer, spaces: /"clusters"/.test(text ?? ''), names: /"cluster_name"/.test(text ?? '') };
        };
        const written = [
            await read(() => readSealedIngestFacts(db, scope, proof, 'e'.repeat(64), null, DOC)),
            await read(() => readSealedIngestFactsUnderApiKey(db, scope, key.proof(AT), 'e'.repeat(64), null, undefined, DOC)),
            await read(() => readEdgeAdmission(db, scope, { tokenHash: child, at: AT, audience: 'edge-rest' }, 'e'.repeat(64), null, null, DOC)),
        ];
        const listed = await read(() => readSpacesUnderSession(db, { projectId: PRJ }, proof));
        const facts = (member: boolean) => [{ facts: { spaceId: 's2', subjectIsMember: member, live: true } }];
        assert.deepEqual(written.map((r) => [r.spaces, r.names, 'candidates' in r.answer ? r.answer.candidates : null]),
            [[true, false, facts(true)], [true, false, facts(false)], [true, false, facts(true)]], 'the memory\'s Space\'s facts read for its gate, no name');
        assert.deepEqual([listed.names, 'spaces' in listed.answer ? listed.answer.spaces.map((c) => c.name) : null], [true, ['A Space', 'A Space']],
            'the control: the list reads the names it shows');
    } finally {
        await client.end({ timeout: 5 });
        await s.sql`DELETE FROM core.projects WHERE project_id = ${PRJ}`;
        await s.sql`DELETE FROM core.authentication_sessions WHERE subject = 'TEST-member'`;
        await s.sql`DELETE FROM core.users WHERE subject IN ('TEST-owner', 'TEST-member', 'TEST-holder')`;
    }
});

// @lesson -- red with a type of the catalog lost, its last among them, or a version's fields, or another project's read (catalogColumn, catalogOf), and with the
// catalog's generation out of the view (viewOf): a tool told that a type the project holds is none, a view's summary kept past a type's commit.
test('@lesson the catalog as the first statements read it: every type of the project, the fields of its versions once, for a session\'s tool and a key\'s; and its part\'s generation in the view, under a session, a key and at the edge, moved by a type\'s commit', async () => {
    const PRJ = 'prj-catalog';
    const type = (projectId: string, typeName: string, version: number, fields: readonly string[]) => s.sql`INSERT INTO core.record_types ${s.sql({
        project_id: projectId, type_name: typeName, version, origin: 'declared', description: 'TEST a type.',
        fields: s.sql.json(fields.map((name) => ({ name, type: 'string', description: 'TEST a field.', required: false }))), unit_key: s.sql.json([]), succession: 'each', subject: s.sql.json([]),
    })}`;
    const counted = (typeName: string) => s.sql`INSERT INTO core.vocabulary_units (project_id, type_name, type_version, entries) VALUES (${PRJ}, ${typeName}, 1, ${[`1${'A'.repeat(20)}`]})`;
    const generation = async () => (await s.sql<Array<{ g: string }>>`SELECT generation::text AS g FROM core.vocabulary_parts WHERE project_id = ${PRJ} AND kind = 'catalog'`)[0]?.g ?? null;
    try {
        await s.sql`INSERT INTO core.users (subject) VALUES ('TEST-owner')`;
        for (const projectId of [PRJ, 'prj-catalog-other']) await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, 'TEST-owner', 'A catalog')`;
        await type(PRJ, 'agreement', 1, ['terms', 'object']);
        await type(PRJ, 'agreement', 2, ['terms', 'notice']);
        await type(PRJ, 'minutes', 1, ['held_on']);
        await type(PRJ, 'warranty', 1, ['term']);
        await type('prj-catalog-other', 'zoning', 1, ['plot']);
        const proof = await signedIn(s.db, 'TEST-owner');
        const child = { tokenHash: bearerSecretHash(`gbe_${mintBearerSecret()}`), at: AT, audience: 'edge-rest' as const };
        await insertEdgeChild(s.db, proof.sessionId, { tokenHash: child.tokenHash, subject: 'TEST-owner', createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
        const key = await keyOf(['space'], PRJ);
        const read = async () => {
            const under = await readSearchFactsUnderSession(s.db, { projectId: PRJ }, proof, { catalog: true });
            const keyed = await readSearchFactsUnderApiKey(s.db, { projectId: PRJ }, key.proof(AT), { catalog: true });
            const edge = await readEdgeSearchFacts(s.db, { projectId: PRJ }, child);
            assert.ok(under.session !== null && keyed.key !== null && edge.credential !== null);
            assert.deepEqual(keyed.catalog, under.catalog, 'a key\'s tool reads the names a session\'s does');
            return { names: under.catalog, generations: [under, keyed, edge].map(({ carry }) => carry.view.catalog) };
        };
        const names = [{ type: 'agreement', fields: ['notice', 'object', 'terms'] }, { type: 'minutes', fields: ['held_on'] }, { type: 'warranty', fields: ['term'] }];
        assert.deepEqual(await read(), { names, generations: [null, null, null] }, 'no part held, no generation');
        const seen = new Set<string | null>();
        for (const typeName of ['agreement', 'minutes']) {
            await counted(typeName);
            const held = await generation();
            assert.deepEqual(await read(), { names, generations: [held, held, held] }, typeName);
            seen.add(held);
        }
        assert.deepEqual([seen.size, seen.has(null)], [2, false], 'each commit moved it');
    } finally {
        await s.sql`DELETE FROM core.authentication_sessions`;
        await s.sql`DELETE FROM core.projects WHERE project_id IN (${PRJ}, 'prj-catalog-other')`;
        await s.sql`DELETE FROM core.users WHERE subject IN ('TEST-owner', 'TEST-holder')`;
    }
});

/** Characters no text column holds as they are, built here rather than typed: a NUL and the two halves of a surrogate pair. */
const NUL = String.fromCharCode(0);
const HIGH = String.fromCharCode(0xd800);

/** A client of its own on the scratch database, and every statement it sends with its parameters. */
function recording() {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ readonly text: string; readonly params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    return { sent, client, db: drizzle(client) };
}

test('a project\'s id no row can hold names no project, and is never sent: the credential is still read', async () => {
    const { sent, client, db } = recording();
    try {
        await s.sql`INSERT INTO core.users (subject) VALUES ('member')`;
        const proof = await signedIn(db, 'member');
        for (const projectId of [`prj-a${NUL}`, `prj-a${HIGH}`]) {
            sent.length = 0;
            assert.deepEqual(await underSession(db, projectId, 'member', proof), { facts: { projectId, subject: 'member', project: null }, candidates: [] });
            assert.equal(sent.length, 1, 'one statement');
            for (const value of sent[0].params.flat()) assert.ok(typeof value !== 'string' || !/[\u0000\ud800-\udfff]/.test(value), JSON.stringify(value));
        }
    } finally {
        await client.end({ timeout: 5 });
        await s.sql`DELETE FROM core.authentication_sessions`;
        await s.sql`DELETE FROM core.users WHERE subject = 'member'`;
    }
});

test('a failed read is a SpaceReadFactsFailure with its code, and its message names no project and no digest', async () => {
    const secret = bearerSecretHash(mintBearerSecret());
    const bare = await createScratchDatabase({ install: false });
    const refused = postgres('postgresql://postgres@127.0.0.1:9/nowhere', { max: 1, connect_timeout: 5, onnotice: () => {} });
    try {
        for (const [db, code] of [[bare.db, '42P01'], [drizzle(refused), 'ECONNREFUSED']] as const) {
            await assert.rejects(readSearchFactsUnderSession(db, { projectId: 'prj-secret' }, { tokenHash: secret, at: AT, thumbprint: null }), (error: unknown) => {
                assert.ok(error instanceof SpaceReadFactsFailure, String(error));
                assert.equal(error.code, code);
                for (const said of [secret, 'prj-secret']) assert.ok(!error.message.includes(said), error.message);
                assert.equal((error as { cause?: unknown }).cause, undefined);
                return true;
            });
        }
    } finally {
        await refused.end({ timeout: 5 });
        await bare.drop();
    }
});

// ------------------------------------------------------------------------------------------------- generated worlds

/** A deterministic generator: the same worlds every run, so a failure names a world that can be run again. */
function generator(seed: number) {
    let x = seed >>> 0;
    const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
    return {
        int: (n: number) => next() % n,
        pick<T>(items: readonly T[]): T { return items[next() % items.length]; },
        coin: (p = 0.5) => (next() % 1000) / 1000 < p,
    };
}

const SPACE_IDS = ['s1', 's2', 's3', 's4'] as const;

function world(seed: number): World {
    const g = generator(seed);
    const projectIds = ['prj-x', 'prj-y'];
    return {
        projects: projectIds.map((projectId, n) => {
            const spaces = SPACE_IDS.filter(() => g.coin(0.7)).map((spaceId) => {
                const state = g.pick(['active', 'rekeying'] as const);
                return { spaceId, state, accessRekey: g.coin(0.3), epoch: g.int(5), tombstoned: g.coin(0.15) };
            });
            const memberships = [];
            for (const subject of SUBJECTS) {
                for (const sp of spaces) {
                    if (g.coin(0.6)) memberships.push({ spaceId: sp.spaceId, subject, tombstoned: g.coin(0.3) });
                }
            }
            return {
                projectId, owner: g.pick(SUBJECTS), status: g.pick(['active', 'active', 'inactive', 'suspended', 'read_only'] as const), tombstoned: g.coin(0.15),
                incarnationId: `00000000-0000-4000-8000-${(seed * 2 + n).toString(16).padStart(12, '0')}`,
                grants: SUBJECTS.filter(() => g.coin(0.3)).map((subject) => ({ subject, revoked: g.coin(0.4) })),
                spaces, memberships,
            };
        }),
    };
}

test('generated worlds: what each subject\'s session reads is the model reading the rows, the edge\'s the same, and nothing under a session that is not live', async () => {
    const WORLDS = 60;
    let compared = 0;
    let dead = 0;
    for (let seed = 1; seed <= WORLDS; seed++) {
        const w = world(seed);
        await inRolledBack(async (tx) => {
            await write(tx, w);
            const store = new PostgresSessionStore(tx);
            const live = new Map<string, SessionProof & { readonly sessionId: string }>();
            for (const subject of SUBJECTS) live.set(subject, await signedIn(tx, subject));
            const revoked = await signedIn(tx, 'member');
            await store.revoke({ ...revoked, at: T0 + 500 });
            const ended = await signedIn(tx, 'admin', { expiresAt: new Date(AT) });
            const unknown = { tokenHash: bearerSecretHash(mintBearerSecret()), at: AT, thumbprint: null };
            for (const projectId of ['prj-x', 'prj-y', 'prj-z']) {
                for (const [subject, proof] of live) {
                    assert.deepEqual(await underSession(tx, projectId, subject, proof), expected(w, projectId, subject), `world ${seed}, ${projectId}, ${subject}`);
                    compared++;
                }
                const [subject, proof] = [...live][seed % live.size];
                assert.deepEqual(await atTheEdge(tx, projectId, subject, proof.sessionId), expected(w, projectId, subject), `world ${seed}, ${projectId}, ${subject}, at the edge`);
                for (const proof of [revoked, ended, unknown]) {
                    assert.deepEqual(await readSearchFactsUnderSession(tx, { projectId }, proof), { session: null });
                    dead++;
                }
                assert.deepEqual(await readEdgeSearchFacts(tx, { projectId }, { tokenHash: live.get('member')!.tokenHash, at: AT, audience: 'edge-rest' }), { credential: null, bound: true }, 'a bound session\'s digest');
                assert.deepEqual(await readEdgeSearchFacts(tx, { projectId }, { tokenHash: unknown.tokenHash, at: AT, audience: 'edge-rest' }), { credential: null, bound: false });
            }
        });
    }
    assert.deepEqual([compared, dead], [WORLDS * 3 * SUBJECTS.length, WORLDS * 3 * 3]);
});

// ------------------------------------------------------------------------------------------------- one statement, no Space bound

test('one statement whatever the Spaces of the project, 1, 30 or 50, its text and its parameters the same, no Space among them; a session live or not, the same', async () => {
    const { sent, client, db } = recording();
    const spaceIds = Array.from({ length: 50 }, (_, i) => `space-${String(i).padStart(2, '0')}`);
    const seen: Array<{ readonly what: string; readonly text: string; readonly params: unknown[] }> = [];
    try {
        await s.sql`INSERT INTO core.users (subject) VALUES ('owner-1')`;
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('prj-count', 'owner-1', 'Counted')`;
        const proof = await signedIn(db, 'owner-1');
        const child = { tokenHash: bearerSecretHash(`gbe_${mintBearerSecret()}`), at: AT, audience: 'edge-rest' as const };
        await insertEdgeChild(db, proof.sessionId, { tokenHash: child.tokenHash, subject: 'owner-1', createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
        let made = 0;
        for (const n of [1, 30, 50]) {
            for (; made < n; made++) await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('prj-count', ${spaceIds[made]}, 'A Space')`;
            const key = n === 1 ? await keyOf(spaceIds, 'prj-count') : null;
            for (const [what, read] of [
                ['a session', async () => (await underSession(db, 'prj-count', 'owner-1', proof)).candidates.length],
                ['the edge', async () => { const r = await readEdgeSearchFacts(db, { projectId: 'prj-count' }, child); return r.credential === null ? -1 : r.carry.view.spaces.length; }],
                ...(key === null ? [] : [['a key', async () => { const r = await readSearchFactsUnderApiKey(db, { projectId: 'prj-count', endUser: `eu_${'7e'.repeat(12)}` }, key.proof(AT), { catalog: true }); return r.key === null ? -1 : r.carry.view.spaces.length; }] as const]),
            ] as ReadonlyArray<readonly [string, () => Promise<number>]>) {
                sent.length = 0;
                assert.equal(await read(), what === 'a key' ? 50 : n, `${what}, ${n} Spaces`);
                assert.equal(sent.length, 1, `${what}, ${n} Spaces: one statement`);
                seen.push({ what, ...sent[0] });
            }
        }
        sent.length = 0;
        assert.deepEqual(await readSearchFactsUnderSession(db, { projectId: 'prj-count' }, { ...proof, tokenHash: bearerSecretHash(mintBearerSecret()) }), { session: null });
        assert.equal(sent.length, 1);
        assert.equal(sent[0].text, seen.find((read) => read.what === 'a session')!.text, 'a session that is not live is answered by the same statement');
    } finally {
        await client.end({ timeout: 5 });
        await s.sql`DELETE FROM core.authentication_sessions`;
        await s.sql`DELETE FROM core.projects WHERE project_id = 'prj-count'`;
        await s.sql`DELETE FROM core.users WHERE subject IN ('owner-1', 'TEST-holder', 'TEST-owner')`;
    }
    for (const what of ['a session', 'the edge']) {
        const of = seen.filter((read) => read.what === what);
        assert.equal(of.length, 3);
        assert.deepEqual([new Set(of.map((read) => read.text)).size, new Set(of.map((read) => JSON.stringify(read.params))).size], [1, 1], `${what}: one text and one list of parameters`);
    }
    for (const { what, text, params } of seen) {
        assert.ok(params.flat().includes('prj-count'), `${what}: the control, the project among its parameters`);
        assert.deepEqual(spaceIds.filter((id) => text.includes(id) || JSON.stringify(params).includes(id)), [], `${what}: no Space in the text or the parameters`);
    }
});
