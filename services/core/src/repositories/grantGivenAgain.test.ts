// @lesson: a key does not come back. It holds only where its holder's grant in force was given no later than the key was made (apiKeys.ts,
// administersLiveProject and holdsAtCommit): the administration given again, a person's keys of before hold nowhere and stay adoptable, and
// those they make after hold. The order is the rows', whatever two replicas' clocks say: a key is made no earlier than its holder's grant
// (delegation.ts), a grant ends past every key of its holder, and is given again from there (people.ts). Each write is handed its replica's
// own instant, and each key is read in both forms of the rule; an order is forced by a row or a lock the suite holds, seen in pg_locks.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { mintApiKeyBearer, proveApiKey } from '../keys/apiKeys.ts';
import type { Delegated, Delegation, KeyRecord, SessionProof } from '../session/ports.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';
import { readApiKey } from './apiKeys.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { addAdministrator } from './people.ts';
import { readSpaceWriteFactsOfKeys } from './spaceWriteFacts.ts';
import { apiKeyWorld, newClientKey, newKeyId, type ClientKey } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
/** The instant the suite reads at, and what another replica's clock shows then, ahead of it. */
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
const HOUR = 3_600_000;
const AHEAD = NOW + HOUR;

before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

let worlds = 0;

/** A project of its own with a Space and an app: its owner, two administrators by a grant given an hour ago, one of whom owns another project, and a session of each. */
async function world() {
    const n = ++worlds;
    const w = { projectId: `prj-again-${n}`, owner: `owner-${n}`, admin: `admin-${n}`, other: `other-${n}` };
    const rows = searchWorld(s);
    await rows.project(w.projectId, w.owner);
    await rows.project(`${w.projectId}-own`, w.admin);
    await rows.space(w.projectId, 's1');
    const keys = apiKeyWorld(s);
    for (const subject of [w.admin, w.other]) await keys.admin(w.projectId, subject, w.owner, new Date(NOW - HOUR));
    return { ...w, appId: await keys.app(w.projectId), byOwner: await session(w.owner), byAdmin: await session(w.admin), byOther: await session(w.other) };
}
type World = Awaited<ReturnType<typeof world>>;

/** An administrator's session of `subject`, as the session layer writes one, and the proof of its key at NOW. */
async function session(subject: string): Promise<SessionProof> {
    const tokenHash = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    await new PostgresSessionStore(s.db).forSubject(subject, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash, createdAt: new Date(NOW - 60_000), expiresAt: new Date(NOW + 600_000) }));
    return { tokenHash, at: NOW, thumbprint: SESSION_KEY.thumbprint };
}

type Made = { readonly record: KeyRecord; readonly bearer: string; readonly client: ClientKey };
type Ask = { readonly by: string; readonly proof: SessionProof; readonly at: number; readonly replaces?: Made; readonly expiresAt?: number; readonly overlapMs?: number };

/** What an issue, a rotation or an adoption by `by`, at the instant its replica's clock shows, came to in the step its route runs. */
async function delegated(w: World, kind: Delegation['kind'], ask: Ask): Promise<Delegated & Pick<Made, 'bearer' | 'client'>> {
    const [bearer, client, digest] = [mintApiKeyBearer(), newClientKey(), () => createHash('sha256').update(randomUUID()).digest('hex')];
    const common = { proof: ask.proof, projectId: w.projectId, keyId: newKeyId(), tokenHash: bearerSecretHash(bearer), clientKey: client, at: ask.at, operation: { keyDigest: digest(), fingerprint: digest() } };
    const scope = { appId: w.appId, name: null, spaceIds: ['s1'], readSpaceIds: [], operations: ['ingest' as const], clear: 'on_request' as const, readClear: 'forbidden' as const, expiresAt: ask.expiresAt ?? ask.at + 24 * HOUR };
    const replaces = ask.replaces?.record.keyId ?? '';
    const delegation: Delegation = kind === 'issue' ? { ...common, ...scope, kind } : kind === 'rotation' ? { ...common, ...scope, kind, replaces, overlapEndsAt: ask.at + (ask.overlapMs ?? HOUR / 2) } : { ...common, kind, replaces };
    return { ...await new PostgresSessionStore(s.db).forSubject(ask.by, 'mint', (tx) => tx.delegate(delegation)), bearer, client };
}

/** A key issued, rotated or adopted, which a lesson takes as made. */
async function make(w: World, kind: Delegation['kind'], ask: Ask): Promise<Made> {
    const made = await delegated(w, kind, ask);
    assert.ok(made.written !== null, `${kind}: written`);
    return { record: made.written, bearer: made.bearer, client: made.client };
}

/** The grant of `subject` ended by the owner, at the instant the owner's replica shows. */
const end = async (w: World, subject: string, at: number) =>
    assert.equal((await new PostgresSessionStore(s.db).forSubject(subject, 'revoke', (tx) => tx.endGrant({ proof: w.byOwner, projectId: w.projectId, at }))).ended, true);
/** The administration given to `subject` again by the owner, at the instant the owner's replica shows. */
const give = async (w: World, subject: string, at: number) => assert.notEqual((await addAdministrator(s.db, w.byOwner, w.projectId, subject, at)).administrator, null);
const grantOf = async (w: World, subject: string) => (await s.sql<Array<{ granted_at: Date; revoked_at: Date | null }>>`SELECT granted_at, revoked_at FROM core.project_admins WHERE project_id = ${w.projectId} AND subject = ${subject}`)[0]!;

const commitForm = (w: World, key: Made, at = NOW) => s.db.transaction(async (tx) =>
    (await readSpaceWriteFactsOfKeys(tx, { projectId: w.projectId, clusterId: 's1' }, [key.record.keyId], () => at)).keys.get(key.record.keyId)?.holds === true);
/** Whether a key holds at NOW, or at the instant given, in the request's form of the rule and in the commit's. */
const holds = async (w: World, key: Made, at = NOW): Promise<[boolean, boolean]> =>
    [(await readApiKey(s.db, proveApiKey(key.bearer, key.client.thumbprint, at)!)).key !== null, await commitForm(w, key, at)];
const YES: [boolean, boolean] = [true, true];
const NO: [boolean, boolean] = [false, false];

test('the administration given again: a key of before holds in neither form and is not revoked, another administrator adopts it and the heir holds; its holder\'s own rotation of one, and a key issued after, hold; another administrator\'s key and the owner\'s hold throughout', async () => {
    const w = await world();
    const ask = { by: w.admin, proof: w.byAdmin, at: NOW - 1_000 };
    const [kept, taken, rotated] = [await make(w, 'issue', ask), await make(w, 'issue', ask), await make(w, 'issue', ask)];
    const theirs = await make(w, 'issue', { by: w.other, proof: w.byOther, at: NOW - 1_000 });
    const owners = await make(w, 'issue', { by: w.owner, proof: w.byOwner, at: NOW - 1_000 });
    assert.deepEqual(await Promise.all([kept, taken, rotated, theirs, owners].map((key) => holds(w, key))), [YES, YES, YES, YES, YES], 'the control');
    await end(w, w.admin, NOW);
    assert.deepEqual(await Promise.all([kept, taken, rotated].map((key) => holds(w, key))), [NO, NO, NO]);
    const byOther = await make(w, 'adoption', { by: w.other, proof: w.byOther, at: NOW, replaces: taken });
    await give(w, w.admin, NOW);
    assert.deepEqual(await Promise.all([kept, taken, rotated].map((key) => holds(w, key))), [NO, NO, NO], 'none comes back');
    const [{ live }] = await s.sql<[{ live: number }]>`SELECT count(*)::int AS live FROM core.api_keys WHERE key_id IN ${s.sql([kept.record.keyId, rotated.record.keyId])} AND revoked_at IS NULL`;
    assert.equal(live, 2, 'neither is revoked');
    const heir = await make(w, 'rotation', { by: w.admin, proof: w.byAdmin, at: NOW, replaces: rotated });
    const after = await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: NOW });
    assert.deepEqual(await Promise.all([byOther, heir, after, theirs, owners].map((key) => holds(w, key))), [YES, YES, YES, YES, YES]);
    assert.deepEqual(await Promise.all([kept, rotated].map((key) => holds(w, key))), [NO, NO], 'nor within a rotation\'s overlap');
    const adopted = await make(w, 'adoption', { by: w.other, proof: w.byOther, at: NOW, replaces: kept });
    assert.deepEqual(await holds(w, adopted), YES, 'adopted after the grant given again, too');
    // Ended and given once more: what they made between the two is of before, too.
    await end(w, w.admin, NOW);
    await give(w, w.admin, NOW);
    assert.deepEqual(await Promise.all([heir, after].map((key) => holds(w, key))), [NO, NO]);
});

for (const kind of ['issue', 'rotation', 'adoption'] as const) {
    test(`two clocks apart, ${kind === 'rotation' ? 'a' : 'an'} ${kind}: made by one an hour ahead of who ends the grant and gives it again, the key does not come back; made by one an hour behind who gave the grant, it is made when the grant was and holds, and does not come back either`, async () => {
        const w = await world();
        const of = async (at: number, what: string): Promise<Made> => {
            const ask = { by: w.admin, proof: w.byAdmin, at };
            if (kind === 'issue') return make(w, kind, ask);
            const replaces = kind === 'rotation' ? await make(w, 'issue', ask) : await make(w, 'issue', { by: w.other, proof: w.byOther, at: NOW });
            assert.deepEqual(await holds(w, replaces), YES, `${what}: the key replaced`);
            return make(w, kind, { ...ask, replaces });
        };
        const early = await of(AHEAD, 'ahead');
        assert.deepEqual([early.record.createdAt.getTime(), await holds(w, early)], [AHEAD, YES], 'ahead of the rest: the control');
        await end(w, w.admin, NOW);
        assert.ok((await grantOf(w, w.admin)).revoked_at!.getTime() >= AHEAD, 'ended past the key');
        await give(w, w.admin, NOW + 1_000);
        assert.deepEqual(await holds(w, early), NO, 'the replica that gave it again is behind the key\'s');
        // Ended by a replica in step and given by one ahead: the next key is made by one in step with the first.
        await end(w, w.admin, NOW);
        await give(w, w.admin, AHEAD + HOUR);
        const late = await of(NOW, 'behind');
        assert.deepEqual([late.record.createdAt, await holds(w, late)], [(await grantOf(w, w.admin)).granted_at, YES], 'made no earlier than its holder\'s grant');
        await end(w, w.admin, NOW);
        await give(w, w.admin, NOW);
        assert.deepEqual([await holds(w, late), await holds(w, early)], [NO, NO]);
    });
}

test('every instant the same, the key\'s, the end\'s and the grant\'s given again: the key does not come back, and one made after at that instant holds', async () => {
    const w = await world();
    const key = await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: NOW });
    await end(w, w.admin, NOW);
    await give(w, w.admin, NOW);
    assert.deepEqual(await holds(w, key), NO);
    assert.deepEqual(await holds(w, await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: NOW })), YES);
});

test('an end no later than its holder\'s grant, given by a clock an hour ahead of its maker\'s, makes no key, and says so: an issue\'s, a rotation\'s, which leaves the key it names as it was, and the key\'s own for an adoption; a millisecond past it, the key is made, and ends then', async () => {
    const w = await world();
    const first = await make(w, 'issue', { by: w.other, proof: w.byOther, at: NOW, expiresAt: AHEAD });
    const longer = await make(w, 'issue', { by: w.other, proof: w.byOther, at: NOW, expiresAt: AHEAD + 1 });
    await end(w, w.admin, NOW);
    await give(w, w.admin, AHEAD);
    const mine = await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: NOW });
    const ask = { by: w.admin, proof: w.byAdmin, at: NOW };
    for (const [kind, replaces] of [['issue', undefined], ['rotation', mine], ['adoption', first]] as const) {
        const none = await delegated(w, kind, { ...ask, ...(replaces === undefined ? {} : { replaces }), expiresAt: AHEAD });
        assert.deepEqual([none.written, none.written === null && none.ended], [null, true], kind);
    }
    assert.deepEqual([await holds(w, mine), await holds(w, first)], [YES, YES], 'neither key is shortened or revoked by what wrote nothing');
    const another = await make(w, 'issue', ask);
    for (const made of [await make(w, 'issue', { ...ask, expiresAt: AHEAD + 1 }), await make(w, 'rotation', { ...ask, replaces: another, expiresAt: AHEAD + 1 }), await make(w, 'adoption', { ...ask, replaces: longer })]) {
        assert.deepEqual([made.record.createdAt.getTime(), made.record.expiresAt.getTime()], [AHEAD, AHEAD + 1]);
        assert.deepEqual([await holds(w, made), await holds(w, made, AHEAD), await holds(w, made, AHEAD + 1)], [YES, YES, NO]);
    }
    // Nothing written for another reason -- the key it names is there no more -- is not said to have ended.
    const gone = await delegated(w, 'adoption', { ...ask, replaces: longer });
    assert.deepEqual([gone.written, gone.written === null && gone.ended], [null, false]);
});

test('a rotation of a key made when its holder\'s grant was, by a clock an hour ahead: with no overlap the old key holds nowhere from the rotation, and the heir holds; with an overlap that ends past the key\'s making it holds until then; rotated in the instant it was made, it ends a microsecond after', async () => {
    const w = await world();
    await end(w, w.admin, NOW);
    await give(w, w.admin, AHEAD);
    const ask = { by: w.admin, proof: w.byAdmin, at: NOW };
    const row = async (key: Made) => (await s.sql<Array<{ revoked: boolean; after: string }>>`SELECT revoked_at IS NOT NULL AS revoked, (expires_at - created_at)::text AS after FROM core.api_keys WHERE key_id = ${key.record.keyId}`)[0];
    for (const [overlapMs, held, after, revoked] of [[0, NO, NO, true], [HOUR - 1, NO, NO, true], [HOUR, YES, NO, false], [2 * HOUR, YES, YES, false]] as const) {
        const old = await make(w, 'issue', ask);
        const heir = await make(w, 'rotation', { ...ask, replaces: old, overlapMs });
        assert.deepEqual([await holds(w, old), await holds(w, old, AHEAD + 1), (await row(old))?.revoked], [held, after, revoked], `an overlap of ${overlapMs} ms`);
        if (overlapMs === HOUR) assert.equal((await row(old))?.after, '00:00:00.000001');
        assert.deepEqual(await holds(w, heir), YES);
    }
});

test('an owner\'s key is made at its maker\'s instant and ends as asked, with a grant\'s row of their own an hour ahead, in force or ended; so is an administrator\'s, their own grant of the project no later, whatever theirs of another project or another\'s of this one', async () => {
    const [w, elsewhere] = [await world(), await world()];
    const keys = apiKeyWorld(s);
    await keys.admin(elsewhere.projectId, w.admin, elsewhere.owner, new Date(AHEAD));
    await s.sql`UPDATE core.project_admins SET granted_at = ${new Date(AHEAD)} WHERE project_id = ${w.projectId} AND subject = ${w.other}`;
    const ask = { by: w.owner, proof: w.byOwner, at: NOW, expiresAt: NOW + HOUR / 2 };
    const asked = [NOW, NOW + HOUR / 2];
    const instants = (key: Made) => [key.record.createdAt.getTime(), key.record.expiresAt.getTime()];
    assert.deepEqual(instants(await make(w, 'issue', { ...ask, by: w.admin, proof: w.byAdmin })), asked, 'the administrator\'s');
    await keys.admin(w.projectId, w.owner, w.owner, new Date(AHEAD));
    for (const row of ['in force', 'ended']) {
        if (row === 'ended') await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${w.owner}`;
        const key = await make(w, 'issue', ask);
        assert.deepEqual([instants(key), await holds(w, key), await holds(w, key, NOW + HOUR / 2)], [asked, YES, NO], row);
    }
});

test('a grant ends past its holder\'s keys of its own project alone: at the remover\'s instant where theirs of another project, another\'s of this one, or none, are ahead', async () => {
    const [w, elsewhere] = [await world(), await world()];
    await apiKeyWorld(s).admin(elsewhere.projectId, w.admin, elsewhere.owner, new Date(NOW - HOUR));
    await make(elsewhere, 'issue', { by: w.admin, proof: w.byAdmin, at: AHEAD });
    await make(w, 'issue', { by: w.other, proof: w.byOther, at: AHEAD });
    await end(w, w.admin, NOW);
    assert.deepEqual((await grantOf(w, w.admin)).revoked_at, new Date(NOW));
    await give(w, w.admin, NOW + 1_000);
    assert.deepEqual((await grantOf(w, w.admin)).granted_at, new Date(NOW + 1_000));
});

// The server's plan of the very statement the step sends, its text and its parameters taken from the driver, run in a transaction rolled back.
test('the end of a grant reads one entry of the index for the last of its holder\'s keys in the project, however many they hold and held; the control, the index without the creation, reads each', async () => {
    const w = await world();
    const KEYS = 3_000;
    await s.sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids, operations, clear_policy, held_by, created_at, expires_at, revoked_at, lineage_id, idempotency_key_digest, request_fingerprint)
        SELECT k.key_id, p.project_id, p.app_id, encode(sha256(k.key_id::bytea), 'hex'), p.client_key_jwk, p.client_key_thumbprint, p.space_ids, p.operations, p.clear_policy, p.held_by, p.created_at - n * interval '1 second', p.expires_at,
            CASE WHEN n % 2 = 0 THEN p.created_at END, k.key_id, encode(sha256((k.key_id || 'op')::bytea), 'hex'), p.request_fingerprint
        FROM core.api_keys p, generate_series(1, ${KEYS}) AS n, LATERAL (SELECT 'key_' || lpad(to_hex(n), 24, '0') AS key_id) AS k
        WHERE p.key_id = ${(await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: NOW })).record.keyId}`;
    await s.sql`ANALYZE core.api_keys`;
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    class RolledBack extends Error {}
    const rolledBack = (error: unknown) => { if (!(error instanceof RolledBack)) throw error; };
    try {
        await new PostgresSessionStore(drizzle(client)).forSubject(w.admin, 'revoke', async (tx) => {
            assert.equal((await tx.endGrant({ proof: w.byOwner, projectId: w.projectId, at: NOW })).ended, true);
            throw new RolledBack();
        }).catch(rolledBack);
    } finally {
        await client.end({ timeout: 5 });
    }
    const [statement] = sent.filter((x) => /project_admins/.test(x.text) && /api_keys/.test(x.text));
    assert.ok(statement !== undefined, 'the statement that ends the grant');
    type Node = { 'Relation Name'?: string; 'Index Name'?: string; 'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; Plans?: Node[] };
    const read = async (change?: string): Promise<Array<[string | undefined, number]>> => {
        const reads: Array<[string | undefined, number]> = [];
        await s.sql.begin(async (tx) => {
            if (change !== undefined) await tx.unsafe(change);
            const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
            const walk = (node: Node) => {
                if (node['Relation Name'] === 'api_keys') reads.push([node['Index Name'], (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops']]);
                for (const child of node.Plans ?? []) walk(child);
            };
            walk(root.Plan as Node);
            throw new RolledBack();
        }).catch(rolledBack);
        return reads;
    };
    assert.deepEqual(await read(), [['api_keys_project_held_by_idx', 1]]);
    const [[, without] = [undefined, 0]] = await read('DROP INDEX core.api_keys_project_held_by_idx; CREATE INDEX api_keys_project_held_by_idx ON core.api_keys (project_id, held_by)');
    assert.ok(without > KEYS, `${without} entries`);
});

// ------------------------------------------------------------------------------------------------- while another write waits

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

/** Resolves once a backend of the scratch database waits on a lock; fails at once where `unless` settles first (waits.ts, heldWaitsReach). */
const waiting = (t: TestContext, unless: Promise<unknown>, what: string): Promise<void> => heldWaitsReach(t, s.sql, s.name, 1, what, unless);

const WAITS = { timeout: 30_000 };

test('a grant given again by an add that waited while another gave it, a key was made by a clock ahead and the grant ended again: the key does not come back, the add\'s instant read off the row\'s last version', WAITS, async (t) => {
    const w = await world();
    await end(w, w.admin, NOW);
    // The add waits at its caller's lock, its snapshot taken: the grant ended, and no key made yet.
    const pause = await holding((tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', w.other])}, 0))`);
    let added: ReturnType<typeof addAdministrator>;
    let key: Made;
    try {
        added = addAdministrator(s.db, w.byOther, w.projectId, w.admin, NOW + 2_000);
        await waiting(t, added, 'the add, at its caller\'s lock');
        await give(w, w.admin, NOW + 1_000);
        key = await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: AHEAD });
        assert.deepEqual(await holds(w, key), YES, 'the control');
        await end(w, w.admin, NOW + 1_000);
    } finally {
        await pause.release();
    }
    assert.equal((await added).administrator?.grantedBy, w.other, 'the add gave it');
    assert.deepEqual(await holds(w, key), NO);
});

for (const change of ['nothing', 'ended', 'ended and given again'] as const) {
    test(`a key's commit that waits at its holder's grant while the row is held, ${change} at its release: it holds where nothing changed, and nowhere else`, WAITS, async (t) => {
        const w = await world();
        const key = await make(w, 'issue', { by: w.admin, proof: w.byAdmin, at: NOW - 1_000 });
        const pause = await holding(async (tx) => {
            await tx`SELECT 1 FROM core.project_admins WHERE project_id = ${w.projectId} AND subject = ${w.admin} FOR UPDATE`;
            if (change !== 'nothing') await tx`UPDATE core.project_admins SET revoked_at = ${new Date(NOW)}, revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
            if (change === 'ended and given again') await tx`UPDATE core.project_admins SET granted_at = revoked_at, revoked_at = NULL, revoked_by = NULL WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
        });
        let committed: Promise<boolean>;
        try {
            committed = commitForm(w, key);
            await waiting(t, committed, 'the commit, at the grant');
        } finally {
            await pause.release();
        }
        assert.deepEqual([await committed, await holds(w, key)], change === 'nothing' ? [true, YES] : [false, NO]);
    });
}
