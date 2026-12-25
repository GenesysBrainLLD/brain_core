// @lesson: a statement's own condition on its caller is a second door no route reaches alone, its guard refusing that caller first. Here
// each condition of each statement is taught alone, the guard out of the way: the statement run with a caller that fails that condition and
// holds every other, which writes nothing -- or, for lockReplacedStatement, is not the caller --, and with the same caller where it holds,
// which writes: the creations', the delegation's, run in the subject's transaction as the routes run them, and the people's. The session's
// conditions -- revoked, ended, of the other use, of another client key, of another token --; and, but for writeProject, which makes the
// project, the project's -- no permission, the grant revoked, the project tombstoned, another project named, the grant of another project
// or subject. An end is a SQL fixture, a request reading its caller and writing on one instant; the facts that do change between a route's
// guard and its statement are taught through the routes too (http/secondDoorsHttp.test.ts). And the delegation's own conditions beside its
// caller's, each behind a check of the route's that refuses first. The same form.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { rows, startHarness, type Harness } from '../http/testing/harness.ts';
import { API_KEY_LIFETIME_DEFAULT_SECONDS } from '../schema/index.ts';
import type { Delegation, SessionProof } from '../session/ports.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { writeProject, writeSpace, type MintedWrap } from './creations.ts';
import { addAdministrator, addMember, removeMember } from './people.ts';
import { apiKeyWorld, newClientKey } from './testing/apiKeyWorld.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;

before(async () => {
    h = await startHarness();
    keys = apiKeyWorld(h.scratch);
});
after(async () => { await h?.close(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
let made = 0;
const fresh = (prefix: string) => `${prefix}-${++made}`;

/** A project of `owner`'s, with a Space and an app: where each statement writes. */
async function projectOf(owner: string): Promise<{ readonly projectId: string; readonly appId: string }> {
    const projectId = `prj_${hex(12)}`;
    await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${owner}) ON CONFLICT DO NOTHING`;
    await rows(h).project(projectId, owner);
    await rows(h).space(projectId, 's1');
    return { projectId, appId: await keys.app(projectId) };
}

/** `subject`'s session of `use`, and its proof at an instant a second after the sign-in, under its own client key. */
async function signedIn(subject: string, use: 'admin' | 'data' = 'admin'): Promise<{ readonly tokenHash: string; readonly proof: SessionProof }> {
    // Its account, which a key it holds or a Space it makes names, whatever it administers.
    await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${subject}) ON CONFLICT DO NOTHING`;
    const { bearer, key } = await h.signIn(subject, { use });
    h.clock.advance(1_000);
    const tokenHash = bearerSecretHash(bearer);
    return { tokenHash, proof: { tokenHash, at: h.clock.now(), thumbprint: key.thumbprint } as SessionProof };
}

/** Who calls a statement: the subject whose lock it runs under, its proof, and the project the statement names. */
type Caller = { readonly subject: string; readonly proof: SessionProof; readonly projectId: string; readonly appId: string };

/** A session's conditions: every site's. */
const SESSION = ['its session revoked', 'its session ended (a SQL fixture: the repository\'s guard, no route reaches it)', 'its session the data plane\'s',
    'its session bound to another client key', 'another token\'s proof'] as const;
/** A project's conditions: every site's but writeProject's. */
const PROJECT = ['neither the owner nor a grant', 'its grant revoked', 'its project tombstoned', 'another project named', 'its grant another project\'s',
    'another subject\'s grant'] as const;
type Condition = typeof SESSION[number] | typeof PROJECT[number];

/** A caller that fails `condition` alone, when `broken`, and otherwise the same caller where it holds. */
async function callerFor(condition: Condition, broken: boolean): Promise<Caller> {
    const subject = fresh('door');
    const owner = fresh('owner');
    const own = async (use: 'admin' | 'data' = 'admin') => ({ subject, ...(await projectOf(subject)), ...(await signedIn(subject, use)) });
    switch (condition) {
        case 'its session revoked': {
            const c = await own();
            if (broken) await h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${c.tokenHash}`;
            return c;
        }
        case 'its session ended (a SQL fixture: the repository\'s guard, no route reaches it)': {
            const c = await own();
            if (broken) await h.scratch.sql`UPDATE core.authentication_sessions SET expires_at = created_at + interval '1 millisecond' WHERE token_hash = ${c.tokenHash}`;
            return c;
        }
        case 'its session the data plane\'s':
            return own(broken ? 'data' : 'admin');
        case 'its session bound to another client key': {
            const c = await own();
            return broken ? { ...c, proof: { ...c.proof, thumbprint: newClientKey().thumbprint } } : c;
        }
        case 'another token\'s proof': {
            // The subject's own session, live, of the administrator's use, bound to the same key: what a statement that did not compare the
            // token would find for a proof that names none.
            const c = await own();
            return broken ? { ...c, proof: { ...c.proof, tokenHash: bearerSecretHash(`gbs_${randomBytes(32).toString('base64url')}`) } } : c;
        }
        case 'neither the owner nor a grant': {
            const p = await projectOf(broken ? owner : subject);
            return { subject, ...p, ...(await signedIn(subject)) };
        }
        case 'its grant revoked': {
            const p = await projectOf(owner);
            await keys.admin(p.projectId, subject, owner);
            if (broken) await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${p.projectId} AND subject = ${subject}`;
            return { subject, ...p, ...(await signedIn(subject)) };
        }
        case 'its project tombstoned': {
            const c = await own();
            if (broken) await h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${c.projectId}`;
            return c;
        }
        case 'another project named': {
            const mine = await projectOf(subject);
            const theirs = await projectOf(owner);
            return { subject, ...(broken ? theirs : mine), ...(await signedIn(subject)) };
        }
        case 'its grant another project\'s': {
            const granted = await projectOf(owner);
            const other = await projectOf(owner);
            await keys.admin(granted.projectId, subject, owner);
            return { subject, ...(broken ? other : granted), ...(await signedIn(subject)) };
        }
        case 'another subject\'s grant': {
            const p = await projectOf(owner);
            await keys.admin(p.projectId, broken ? fresh('other') : subject, owner);
            return { subject, ...p, ...(await signedIn(subject)) };
        }
    }
}

/** A minted wrap of the shapes the store keeps: a kid of the masker's form and 60 bytes. TEST material, never opened. */
const wrap = (): MintedWrap => ({ keyId: 'A'.repeat(43), ciphertext: new Uint8Array(60) });
const operation = () => ({ keyDigest: hex(32), fingerprint: hex(32) });
const store = () => new PostgresSessionStore(h.database.db);

/** What is written of a person: their account, their row of the table, and the audit line that names them. */
async function rowsOf(person: string, table: 'project_admins' | 'cluster_members'): Promise<string> {
    const [row] = await h.scratch.sql.unsafe(`SELECT (SELECT count(*)::int FROM core.users WHERE subject = $1) AS account, (SELECT count(*)::int FROM core.${table} WHERE subject = $1) AS row,
        (SELECT count(*)::int FROM core.audit_logs WHERE target_doc_path LIKE '%:' || $1) AS audit`, [person]);
    return `${row!.account} account, ${row!.row} row, ${row!.audit} audit`;
}

/** What a statement did with its caller: wrote, or not; the killer, whether it held its caller and how many keys it revoked. */
const SITES: ReadonlyArray<{ readonly site: string; readonly conditions: readonly Condition[]; readonly run: (c: Caller) => Promise<string> }> = [
    {
        site: 'writeProject (creations.ts)',
        conditions: SESSION,
        run: async (c) => (await h.database.db.transaction((tx) => writeProject(tx, { proof: c.proof, projectId: `prj_${hex(12)}`, incarnation: randomUUID(), name: 'Second doors', operation: operation(), root: wrap() }))).kind,
    },
    {
        site: 'writeSpace (creations.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => (await h.database.db.transaction((tx) => writeSpace(tx, {
            proof: c.proof, projectId: c.projectId, spaceId: `space_${hex(12)}`, name: 'Second doors', description: null, operation: operation(), epochKey: wrap(),
        }))).kind,
    },
    {
        site: 'delegationStatement (delegation.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => {
            const client = newClientKey();
            const issue: Delegation = {
                kind: 'issue', proof: c.proof, projectId: c.projectId, keyId: `key_${hex(12)}`, tokenHash: bearerSecretHash(`gbk_${randomBytes(32).toString('base64url')}`),
                clientKey: { jwk: client.jwk, thumbprint: client.thumbprint }, at: c.proof.at, operation: operation(),
                appId: c.appId, name: null, spaceIds: ['s1'], readSpaceIds: [], operations: ['ingest'], clear: 'on_request', readClear: 'forbidden', expiresAt: c.proof.at + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000,
            };
            return (await store().forSubject(c.subject, 'mint', (tx) => tx.delegate(issue))).written === null ? 'nothing' : 'written';
        },
    },
    {
        site: 'lockReplacedStatement\'s callerOk (delegation.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => ((await store().forSubject(c.subject, 'mint', (tx) => tx.lockReplaced(c.proof, c.projectId, `key_${hex(12)}`, hex(32)))).callerOk ? 'caller' : 'no caller'),
    },
    {
        site: 'killStatement\'s eligible (delegation.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => {
            // A subject of its own holding a key of the project: what the killer revokes, or not.
            const holder = fresh('holder');
            await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${holder}) ON CONFLICT DO NOTHING`;
            await keys.key({ projectId: c.projectId, appId: c.appId, heldBy: holder, spaceIds: ['s1'], createdAt: new Date(c.proof.at - 1_000) });
            const killed = await store().forSubject(holder, 'revoke', (tx) => tx.kill({ proof: c.proof, projectId: c.projectId, at: c.proof.at }));
            const [{ live }] = await h.scratch.sql<Array<{ live: number }>>`SELECT count(*)::int AS live FROM core.api_keys WHERE held_by = ${holder} AND revoked_at IS NULL`;
            return `${killed.callerOk ? 'eligible' : 'refused'}, ${killed.keysRevoked} revoked, ${live} live`;
        },
    },
    {
        site: 'addAdministrator (people.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => {
            const person = fresh('added');
            const added = await addAdministrator(h.database.db, c.proof, c.projectId, person, c.proof.at);
            return `${added.administrator === null ? 'nothing' : 'granted'}, ${await rowsOf(person, 'project_admins')}`;
        },
    },
    {
        site: 'addMember (people.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => {
            const person = fresh('added');
            const added = await addMember(h.database.db, c.proof, c.projectId, 's1', person, c.proof.at);
            return `${added.member === null ? 'nothing' : 'added'}, ${await rowsOf(person, 'cluster_members')}`;
        },
    },
    {
        site: 'removeMember (people.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => {
            const person = fresh('removed');
            await rows(h).member(c.projectId, 's1', person);
            const removed = await removeMember(h.database.db, c.proof, c.projectId, 's1', person, c.proof.at);
            const [{ ended }] = await h.scratch.sql<Array<{ ended: boolean }>>`SELECT deleted_at IS NOT NULL AS ended FROM core.cluster_members WHERE subject = ${person}`;
            return `${removed.removed ? 'removed' : 'nothing'}, ended ${ended}, ${await rowsOf(person, 'cluster_members')}`;
        },
    },
    {
        site: 'endGrantStatement\'s eligible (people.ts)',
        conditions: [...SESSION, ...PROJECT],
        run: async (c) => {
            const person = fresh('ended');
            await keys.admin(c.projectId, person, person);
            const done = await store().forSubject(person, 'revoke', (tx) => tx.endGrant({ proof: c.proof, projectId: c.projectId, at: c.proof.at }));
            const [{ ended }] = await h.scratch.sql<Array<{ ended: boolean }>>`SELECT revoked_at IS NOT NULL AS ended FROM core.project_admins WHERE subject = ${person}`;
            return `${done.callerOk ? 'eligible' : 'refused'}, ${done.ended ? 'ended' : 'nothing'}, ended ${ended}, ${await rowsOf(person, 'project_admins')}`;
        },
    },
];

/** What each site does with a caller that fails the condition, and with one where it holds. */
const OUTCOMES: Readonly<Record<string, readonly [string, string]>> = {
    'writeProject (creations.ts)': ['not_admitted', 'created'],
    'writeSpace (creations.ts)': ['not_admitted', 'created'],
    'delegationStatement (delegation.ts)': ['nothing', 'written'],
    'lockReplacedStatement\'s callerOk (delegation.ts)': ['no caller', 'caller'],
    'killStatement\'s eligible (delegation.ts)': ['refused, 0 revoked, 1 live', 'eligible, 1 revoked, 0 live'],
    'addAdministrator (people.ts)': ['nothing, 0 account, 0 row, 0 audit', 'granted, 1 account, 1 row, 1 audit'],
    'addMember (people.ts)': ['nothing, 0 account, 0 row, 0 audit', 'added, 1 account, 1 row, 1 audit'],
    'removeMember (people.ts)': ['nothing, ended false, 1 account, 1 row, 0 audit', 'removed, ended true, 1 account, 1 row, 1 audit'],
    'endGrantStatement\'s eligible (people.ts)': ['refused, nothing, ended false, 1 account, 1 row, 0 audit', 'eligible, ended, ended true, 1 account, 1 row, 1 audit'],
};

for (const { site, conditions, run } of SITES) {
    for (const condition of conditions) {
        test(`the second door of ${site}: ${condition} -- nothing; the control, the condition holding, written`, async () => {
            const refused = await run(await callerFor(condition, true));
            const held = await run(await callerFor(condition, false));
            assert.deepEqual([refused, held], OUTCOMES[site]);
        });
    }
}

test('every site has its lessons: five conditions of the session at each, six of the project at each but writeProject', () => {
    assert.deepEqual(SITES.map((s) => [s.site, s.conditions.length]), [
        ['writeProject (creations.ts)', 5], ['writeSpace (creations.ts)', 11], ['delegationStatement (delegation.ts)', 11],
        ['lockReplacedStatement\'s callerOk (delegation.ts)', 11], ['killStatement\'s eligible (delegation.ts)', 11],
        ['addAdministrator (people.ts)', 11], ['addMember (people.ts)', 11], ['removeMember (people.ts)', 11], ['endGrantStatement\'s eligible (people.ts)', 11],
    ]);
});

// -------------------------------------------------------------------------------- the delegation's own conditions, beside its caller's

// @lesson: four conditions of the delegation's statements that are no caller's, each behind a check of the route's that refuses first, so a
// second door no route reaches alone -- the holder not barred, a rotation's key held by its caller and of the app it names, and the key a
// rotation locks of its project. Each in this file's form: the statement run with what fails the condition alone, and the control where it
// holds. A barred subject whose session is live is a SQL fixture, as the expiry is: the bar revokes the subject's sessions in its own
// transaction.

/** A project of the caller's own, its Space and two apps, and the caller's administrator's session. */
async function ownWithTwoApps(): Promise<Caller & { readonly otherApp: string }> {
    const subject = fresh('own');
    const p = await projectOf(subject);
    return { subject, ...p, otherApp: await keys.app(p.projectId), ...(await signedIn(subject)) };
}

/** A key of the project `projectId`'s app `appId`, held by `heldBy`, issued a minute before the caller's instant. */
const keyOf = (c: Caller, heldBy: string, appId: string = c.appId, projectId: string = c.projectId) =>
    keys.key({ projectId, appId, heldBy, spaceIds: ['s1'], operations: ['ingest'], createdAt: new Date(c.proof.at - 60_000) });

/** A delegation of `c`'s: an issue, or a rotation of `replaces` naming `appId`, its old key's end at the instant. */
function delegationOf(c: Caller, rotation?: { readonly replaces: string; readonly appId: string }): Delegation {
    const client = newClientKey();
    const common = {
        proof: c.proof, projectId: c.projectId, keyId: `key_${hex(12)}`, tokenHash: bearerSecretHash(`gbk_${randomBytes(32).toString('base64url')}`),
        clientKey: { jwk: client.jwk, thumbprint: client.thumbprint }, at: c.proof.at, operation: operation(),
        name: null, spaceIds: ['s1'], readSpaceIds: [], operations: ['ingest'] as const, clear: 'on_request' as const, readClear: 'forbidden' as const, expiresAt: c.proof.at + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000,
    };
    return rotation === undefined ? { ...common, kind: 'issue', appId: c.appId } : { ...common, kind: 'rotation', appId: rotation.appId, replaces: rotation.replaces, overlapEndsAt: c.proof.at };
}
const delegated = async (c: Caller, d: Delegation) => ((await store().forSubject(c.subject, 'mint', (tx) => tx.delegate(d))).written === null ? 'nothing' : 'written');

test('the delegation\'s own door, delegationStatement\'s holder: its caller\'s subject barred, its session live (a SQL fixture: the bar revokes the sessions) -- nothing; the control, written', async () => {
    const broken = await ownWithTwoApps();
    await h.scratch.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${broken.subject}, now())`;
    const held = await ownWithTwoApps();
    assert.deepEqual([await delegated(broken, delegationOf(broken)), await delegated(held, delegationOf(held))], ['nothing', 'written']);
});

test('the delegation\'s own door, a rotation\'s source: a key another subject holds, the caller administering the project -- nothing; the control, its own key, written', async () => {
    const broken = await ownWithTwoApps();
    const other = fresh('other');
    await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${other}) ON CONFLICT DO NOTHING`;
    const theirs = await keyOf(broken, other);
    const held = await ownWithTwoApps();
    const mine = await keyOf(held, held.subject);
    assert.deepEqual([
        await delegated(broken, delegationOf(broken, { replaces: theirs.keyId, appId: broken.appId })), await delegated(held, delegationOf(held, { replaces: mine.keyId, appId: held.appId })),
    ], ['nothing', 'written']);
});

test('the delegation\'s own door, a rotation\'s source: another app named than its key\'s -- nothing; the control, its key\'s app, written', async () => {
    const broken = await ownWithTwoApps();
    const k = await keyOf(broken, broken.subject);
    const held = await ownWithTwoApps();
    const mine = await keyOf(held, held.subject);
    assert.deepEqual([
        await delegated(broken, delegationOf(broken, { replaces: k.keyId, appId: broken.otherApp })), await delegated(held, delegationOf(held, { replaces: mine.keyId, appId: held.appId })),
    ], ['nothing', 'written']);
});

test('the delegation\'s own door, lockReplacedStatement\'s key: a key of another project the caller holds -- no key; the control, the project\'s key, found', async () => {
    const c = await ownWithTwoApps();
    const elsewhere = await projectOf(c.subject);
    const theirs = await keyOf(c, c.subject, elsewhere.appId, elsewhere.projectId);
    const mine = await keyOf(c, c.subject);
    const read = async (keyId: string) => ((await store().forSubject(c.subject, 'mint', (tx) => tx.lockReplaced(c.proof, c.projectId, keyId, hex(32)))).key === null ? 'no key' : 'key');
    assert.deepEqual([await read(theirs.keyId), await read(mine.keyId)], ['no key', 'key']);
});

// @lesson: three more conditions of the delegation's statements that are no caller's -- the operation a rotation finds by its key, of its
// holder alone; an adoption's key not ended; an adoption's key of the project it names. Each in this file's form.

/** An adoption of `replaces` by `c`. */
const adoptionOf = (c: Caller, replaces: string): Delegation => {
    const client = newClientKey();
    return {
        kind: 'adoption', proof: c.proof, projectId: c.projectId, keyId: `key_${hex(12)}`, tokenHash: bearerSecretHash(`gbk_${randomBytes(32).toString('base64url')}`),
        clientKey: { jwk: client.jwk, thumbprint: client.thumbprint }, at: c.proof.at, operation: operation(), replaces,
    };
};

/** A subject of its own holding a key of `c`'s project, ending at `expiresAt` if given. */
async function heldByAnother(c: Caller, expiresAt?: Date) {
    const holder = fresh('holder');
    await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${holder}) ON CONFLICT DO NOTHING`;
    return keys.key({ projectId: c.projectId, appId: c.appId, heldBy: holder, spaceIds: ['s1'], operations: ['ingest'], createdAt: new Date(c.proof.at - 7_200_000), ...(expiresAt === undefined ? {} : { expiresAt }) });
}

test('the delegation\'s own door, lockReplacedStatement\'s operation: another subject\'s key under the same operation\'s key is no replay of this caller\'s -- none; the control, its own, found', async () => {
    const c = await ownWithTwoApps();
    const digest = hex(32);
    const theirs = await heldByAnother(c);
    await h.scratch.sql`UPDATE core.api_keys SET idempotency_key_digest = ${digest} WHERE key_id = ${theirs.keyId}`;
    const mineDigest = hex(32);
    const mine = await keyOf(c, c.subject);
    await h.scratch.sql`UPDATE core.api_keys SET idempotency_key_digest = ${mineDigest} WHERE key_id = ${mine.keyId}`;
    const named = async (keyDigest: string) => ((await store().forSubject(c.subject, 'mint', (tx) => tx.lockReplaced(c.proof, c.projectId, `key_${hex(12)}`, keyDigest))).operationKey === null ? 'none' : 'its operation');
    assert.deepEqual([await named(digest), await named(mineDigest)], ['none', 'its operation']);
});

test('the delegation\'s own door, an adoption\'s source: a key whose end passed -- nothing; the control, a key that holds, written', async () => {
    const broken = await ownWithTwoApps();
    const ended = await heldByAnother(broken, new Date(broken.proof.at - 3_600_000));
    const held = await ownWithTwoApps();
    const live = await heldByAnother(held);
    assert.deepEqual([await delegated(broken, adoptionOf(broken, ended.keyId)), await delegated(held, adoptionOf(held, live.keyId))], ['nothing', 'written']);
});

test('the delegation\'s own door, an adoption\'s source: a key of another project, the caller administering the one it names -- nothing; the control, the project\'s key, written', async () => {
    const broken = await ownWithTwoApps();
    const elsewhere = await ownWithTwoApps();
    const theirs = await heldByAnother(elsewhere);
    const held = await ownWithTwoApps();
    const mine = await heldByAnother(held);
    assert.deepEqual([await delegated(broken, adoptionOf(broken, theirs.keyId)), await delegated(held, adoptionOf(held, mine.keyId))], ['nothing', 'written']);
});

// @lesson: three conditions of the source a rotation and an adoption share -- the key not revoked, not ended, of an app live -- taught for
// both: the rotation's half stands behind the route's own check of the old key, and without it the statement lets a rotation of a revoked
// key write a live heir. For an adoption, a key ended and a key of another project are refused by the database too -- the lifetime's CHECK,
// the app's foreign key --, so their lessons above are red under the condition's mutant by the database's refusal: the condition is held
// all the same.

/** A key of `c`'s own, ending at `expiresAt` if given. */
const ownKeyOf = (c: Caller, expiresAt?: Date) =>
    keys.key({ projectId: c.projectId, appId: c.appId, heldBy: c.subject, spaceIds: ['s1'], operations: ['ingest'], createdAt: new Date(c.proof.at - 7_200_000), ...(expiresAt === undefined ? {} : { expiresAt }) });

test('the delegation\'s own door, a rotation\'s source: its own key whose end passed -- nothing; the control, its own key live, written', async () => {
    const broken = await ownWithTwoApps();
    const ended = await ownKeyOf(broken, new Date(broken.proof.at - 3_600_000));
    const held = await ownWithTwoApps();
    const live = await ownKeyOf(held);
    assert.deepEqual([
        await delegated(broken, delegationOf(broken, { replaces: ended.keyId, appId: broken.appId })), await delegated(held, delegationOf(held, { replaces: live.keyId, appId: held.appId })),
    ], ['nothing', 'written']);
});

test('the delegation\'s own door, a rotation\'s source: its own key revoked -- nothing; the control, its own key live, written', async () => {
    const broken = await ownWithTwoApps();
    const revoked = await ownKeyOf(broken);
    await h.scratch.sql`UPDATE core.api_keys SET revoked_at = created_at WHERE key_id = ${revoked.keyId}`;
    const held = await ownWithTwoApps();
    const live = await ownKeyOf(held);
    assert.deepEqual([
        await delegated(broken, delegationOf(broken, { replaces: revoked.keyId, appId: broken.appId })), await delegated(held, delegationOf(held, { replaces: live.keyId, appId: held.appId })),
    ], ['nothing', 'written']);
});

test('the delegation\'s own door, a rotation\'s source: its own key of an app removed, its row unrevoked (a key committed while the removal waited) -- nothing; the control, written', async () => {
    const broken = await ownWithTwoApps();
    const k = await ownKeyOf(broken);
    await h.scratch.sql`UPDATE core.apps SET deleted_at = greatest(now(), created_at), deleted_by = ${broken.subject} WHERE app_id = ${broken.appId}`;
    const held = await ownWithTwoApps();
    const live = await ownKeyOf(held);
    assert.deepEqual([
        await delegated(broken, delegationOf(broken, { replaces: k.keyId, appId: broken.appId })), await delegated(held, delegationOf(held, { replaces: live.keyId, appId: held.appId })),
    ], ['nothing', 'written']);
});
