// The caller of an administration route (administration.ts), on Postgres: the refusal each caller meets, in its order, and the condition a
// write carries. The owner and a live grant's holder administer; a revoked grant, a Space's member and an outsider
// are refused by their codes -- operation_not_permitted for a member, not_a_member for the rest --, a tombstoned or absent project is
// project_not_found whoever asks; an administrator's data session is admin_session_required on a write and holds on a read; another key's
// proof, an ended or revoked session and an unknown bearer read no session, unauthorized. The condition a write selects from yields the
// administrator only for a live session of that use, bound to the proof's key, whose subject still administers the live project; the read is
// one statement with no lock and no write, two round trips warm. A project's settings changed lock nothing of another project's Spaces.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import type { SessionProof, SessionUse } from '../session/ports.ts';
import { SESSION_KEY, boundClient } from '../session/testing/boundClient.ts';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { administrationRefusal, administratorOf, readAdministrationCaller, type AdministrationCaller } from './administration.ts';
import { createApp, deleteApp, updateApp } from './apps.ts';
import { revokeKeyStatement } from './delegation.ts';
import { changePolicy } from './policy.ts';
import { withheldWords } from './documentStages.ts';
import { updateProjectSettings } from './projects.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
const PRJ = 'prj-administration';
const GONE = 'prj-administration-gone';
const OWNER = 'owner-administration';
const ADMIN = 'admin-administration';
const FORMER = 'former-administration';
const MEMBER = 'member-administration';
const REMOVED = 'removed-administration';
const OUTSIDER = 'outsider-administration';
const AT = Date.UTC(2026, 10, 6, 12, 0, 0);
const READ_AT = AT + 1_000;

before(async () => {
    s = await createScratchDatabase();
    const world = searchWorld(s);
    const keys = apiKeyWorld(s);
    await world.project(PRJ, OWNER);
    await world.project(GONE, OWNER);
    await s.db.execute(sql`UPDATE core.projects SET deleted_at = ${new Date(AT).toISOString()}::timestamptz WHERE project_id = ${GONE}`);
    await world.space(PRJ, 's1');
    await world.space(PRJ, 'gone-space');
    await world.member(PRJ, 's1', MEMBER);
    await world.member(PRJ, 's1', REMOVED);
    await s.db.execute(sql`UPDATE core.cluster_members SET deleted_at = ${new Date(AT).toISOString()}::timestamptz, deleted_by = ${OWNER} WHERE project_id = ${PRJ} AND subject = ${REMOVED}`);
    await world.member(PRJ, 'gone-space', FORMER);
    await s.db.execute(sql`UPDATE core.clusters SET deleted_at = ${new Date(AT).toISOString()}::timestamptz WHERE project_id = ${PRJ} AND cluster_id = 'gone-space'`);
    await keys.admin(PRJ, ADMIN, OWNER);
    await keys.admin(PRJ, FORMER, OWNER);
    await s.db.execute(sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${PRJ} AND subject = ${FORMER}`);
    await world.user(OUTSIDER);
});
after(async () => { await s?.drop(); });

/** A session of `subject` and `use`, written as the session layer writes one, and the proof of its key at READ_AT. */
async function session(subject: string, use: SessionUse, options: { readonly endsAt?: number; readonly db?: typeof s.db } = {}): Promise<{ readonly bearer: string; readonly proof: SessionProof }> {
    const bearer = `gbs_${mintBearerSecret()}`;
    await new PostgresSessionStore(options.db ?? s.db).forSubject(subject, 'mint', (tx) => tx.insert({
        use, key: SESSION_KEY, tokenHash: bearerSecretHash(bearer), createdAt: new Date(AT), expiresAt: new Date(options.endsAt ?? AT + 600_000),
    }));
    return { bearer, proof: { tokenHash: bearerSecretHash(bearer), at: READ_AT, thumbprint: SESSION_KEY.thumbprint } };
}

const refusalOf = async (proof: SessionProof, projectId: string, use: 'admin' | 'any') => administrationRefusal(await readAdministrationCaller(s.db, proof, projectId), use);

// @lesson -- red with a caller's read that makes a deleted membership row a member: operation_not_permitted where not_a_member is due.
test('each caller meets its refusal, in the route\'s order: the owner and a live grant pass with the administrator\'s session, the rest by their codes', async () => {
    const want: Array<[string, SessionUse, string, 'admin' | 'any', string | null]> = [
        [OWNER, 'admin', PRJ, 'admin', null],
        [ADMIN, 'admin', PRJ, 'admin', null],
        [OWNER, 'data', PRJ, 'admin', 'admin_session_required'],
        [ADMIN, 'data', PRJ, 'admin', 'admin_session_required'],
        [OWNER, 'data', PRJ, 'any', null],
        [ADMIN, 'data', PRJ, 'any', null],
        [MEMBER, 'admin', PRJ, 'admin', 'operation_not_permitted'],
        [MEMBER, 'data', PRJ, 'admin', 'operation_not_permitted'],
        [MEMBER, 'data', PRJ, 'any', 'operation_not_permitted'],
        // A revoked grant administers nothing, and a membership of a Space that is gone makes no member, nor does a membership row
        // deleted, of a live Space.
        [FORMER, 'admin', PRJ, 'admin', 'not_a_member'],
        [REMOVED, 'admin', PRJ, 'admin', 'not_a_member'],
        [REMOVED, 'data', PRJ, 'any', 'not_a_member'],
        [OUTSIDER, 'admin', PRJ, 'admin', 'not_a_member'],
        [OUTSIDER, 'admin', PRJ, 'any', 'not_a_member'],
        // A tombstoned project, and one that never was, whoever asks.
        [OWNER, 'admin', GONE, 'admin', 'project_not_found'],
        [OWNER, 'admin', 'prj-administration-never', 'admin', 'project_not_found'],
        [OUTSIDER, 'data', 'prj-administration-never', 'any', 'project_not_found'],
    ];
    const got: typeof want = [];
    for (const [subject, use, projectId, needs] of want) {
        const { proof } = await session(subject, use);
        got.push([subject, use, projectId, needs, await refusalOf(proof, projectId, needs)]);
    }
    assert.deepEqual(got, want);
});

test('no session is read for another key\'s proof, an ended or revoked session, or an unknown bearer: unauthorized, the reason the outcome\'s', async () => {
    const live = await session(OWNER, 'admin');
    const another = { ...live.proof, thumbprint: boundClient().thumbprint };
    assert.deepEqual(await readAdministrationCaller(s.db, another, PRJ), { session: null, reason: 'client_proof_invalid' });
    const ended = await session(OWNER, 'admin', { endsAt: READ_AT });
    assert.deepEqual(await readAdministrationCaller(s.db, ended.proof, PRJ), { session: null, reason: 'no_live_session' });
    const revoked = await session(OWNER, 'admin');
    await s.db.execute(sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${revoked.proof.tokenHash}`);
    assert.deepEqual(await readAdministrationCaller(s.db, revoked.proof, PRJ), { session: null, reason: 'no_live_session' });
    const unknown = { tokenHash: bearerSecretHash(`gbs_${mintBearerSecret()}`), at: READ_AT, thumbprint: SESSION_KEY.thumbprint };
    const read: AdministrationCaller = await readAdministrationCaller(s.db, unknown, PRJ);
    assert.deepEqual(read, { session: null, reason: 'no_live_session' });
    assert.equal(administrationRefusal(read, 'any'), 'unauthorized');
    // The control: the live one reads, with its use.
    const control = await readAdministrationCaller(s.db, live.proof, PRJ);
    assert.ok(control.session !== null);
    assert.deepEqual([control.session.subject, control.session.use, control.projectLive, control.administers], [OWNER, 'admin', true, true]);
});

test('the condition a write selects from: the administrator alone, of the administrator\'s use, bound to the proof\'s key, while it administers the live project', async () => {
    const subjectsOf = async (proof: SessionProof, projectId: string) => (await administratorOf(s.db, proof, projectId)).map((r) => r.subject);
    const owner = await session(OWNER, 'admin');
    const admin = await session(ADMIN, 'admin');
    const dataAdmin = await session(ADMIN, 'data');
    const member = await session(MEMBER, 'admin');
    assert.deepEqual(await subjectsOf(owner.proof, PRJ), [OWNER]);
    assert.deepEqual(await subjectsOf(admin.proof, PRJ), [ADMIN]);
    assert.deepEqual(await subjectsOf(dataAdmin.proof, PRJ), [], 'the data plane\'s session writes nothing');
    assert.deepEqual(await subjectsOf(member.proof, PRJ), [], 'a member writes nothing');
    assert.deepEqual(await subjectsOf({ ...admin.proof, thumbprint: boundClient().thumbprint }, PRJ), [], 'another key\'s proof writes nothing');
    assert.deepEqual(await subjectsOf(owner.proof, GONE), [], 'a tombstoned project is administered by nobody');
    // The grant revoked since: the same session writes nothing; given back, it writes again -- the condition is read, never remembered.
    await s.db.execute(sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${PRJ} AND subject = ${ADMIN}`);
    assert.deepEqual(await subjectsOf(admin.proof, PRJ), []);
    await s.db.execute(sql`UPDATE core.project_admins SET revoked_at = NULL, revoked_by = NULL WHERE project_id = ${PRJ} AND subject = ${ADMIN}`);
    assert.deepEqual(await subjectsOf(admin.proof, PRJ), [ADMIN]);
});

test('the caller\'s read is one statement, no lock and no write, two round trips warm', async (t: TestContext) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    const relay = await heldRelay(log.url, {});
    const product = connectDatabase(relay.url, { max: 1 });
    try {
        const { proof } = await session(OWNER, 'admin', { db: product.db });
        const counts: Array<{ roundTrips: number; statements: string[] }> = [];
        for (let i = 0; i < 2; i++) {
            const before = relay.counts();
            log.clear();
            assert.equal(administrationRefusal(await readAdministrationCaller(product.db, proof, PRJ), 'admin'), null);
            counts.push({ roundTrips: relay.counts().roundTrips - before.roundTrips, statements: log.statements().map((text) => text.trim().toLowerCase()) });
        }
        t.diagnostic(JSON.stringify(counts.map(({ roundTrips }) => roundTrips)));
        assert.equal(counts[1].roundTrips, 2, 'warm: one statement, two round trips');
        assert.equal(counts[1].statements.length, 1);
        assert.match(counts[1].statements[0], /^select /);
        assert.doesNotMatch(counts[1].statements[0], /\bfor (share|update|no key update|key share)\b/);
    } finally {
        await product.close();
        await relay.close();
        await log.close();
    }
});

type PlanNode = { 'Relation Name'?: string; Plans?: PlanNode[] };

/**
 * The scans of the sessions and of the grants the server plans for the one statement `call` sends, its text and parameters as a client of
 * the suite's own sends them; the statement runs, its plan read after with EXPLAIN alone.
 */
async function planned(call: (db: Executor) => Promise<unknown>): Promise<{ readonly sessions: number; readonly grants: number }> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(url.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        await call(drizzle(client));
    } finally {
        await client.end({ timeout: 5 });
    }
    const statements = sent.filter((x) => !/pg_catalog\.pg_type/.test(x.text));
    assert.equal(statements.length, 1, 'one statement');
    const [{ text, params }] = statements as [{ text: string; params: unknown[] }];
    const [{ 'QUERY PLAN': [root] }] = await s.sql.unsafe(`EXPLAIN (COSTS OFF, FORMAT JSON) ${text}`, params as never[]);
    const scans = { sessions: 0, grants: 0 };
    const walk = (node: PlanNode) => {
        if (node['Relation Name'] === 'authentication_sessions') scans.sessions += 1;
        if (node['Relation Name'] === 'project_admins') scans.grants += 1;
        for (const child of node.Plans ?? []) walk(child);
    };
    walk(root.Plan as PlanNode);
    return scans;
}

// @lesson -- red with a write that carries its caller's read reading its administrator a second time beside it (apps.ts, projects.ts,
// delegation.ts, policy.ts: administratorOf in place of ADMINISTERING_CALLER): the session and the grants planned again on one snapshot.
test('@lesson a write made in its caller\'s read\'s own statement plans the session and the grants as that read does, no second time: an app\'s creation, update, approval and removal, the project\'s settings, a key\'s revocation and the policy\'s change', async () => {
    const admin = await session(ADMIN, 'admin');
    const keys = apiKeyWorld(s);
    const host = `app_${'7a'.repeat(12)}`;
    const key = await keys.key({ projectId: PRJ, appId: await keys.app(PRJ), heldBy: ADMIN, spaceIds: ['s1'], createdAt: new Date(AT) });
    const read = await planned((db) => readAdministrationCaller(db, admin.proof, PRJ));
    assert.equal(read.grants, 1, 'the caller\'s read: its grant once');
    const writes: ReadonlyArray<readonly [string, (db: Executor) => Promise<unknown>]> = [
        ['an app\'s creation', (db) => createApp(db, admin.proof, {
            appId: host, projectId: PRJ, name: 'A host', kind: 'mcp_client', mcpClientId: 'https://host.suite.example/client.json', clear: 'on_request',
            requestsPerMinute: null, at: READ_AT, operation: { keyDigest: 'c'.repeat(64), fingerprint: 'd'.repeat(64) },
        })],
        ['an app\'s update', (db) => updateApp(db, admin.proof, PRJ, host, null, { name: 'A host renamed' })],
        ['an approval', (db) => updateApp(db, admin.proof, PRJ, host, null, { approval: 'approved' })],
        ['an app\'s removal', (db) => deleteApp(db, admin.proof, PRJ, host, READ_AT)],
        ['the project\'s settings', (db) => updateProjectSettings(db, admin.proof, PRJ, { recordExtraction: true })],
        ['a key\'s revocation', (db) => revokeKeyStatement(db, admin.proof, PRJ, key.keyId, READ_AT)],
        ['the policy\'s change', (db) => changePolicy(db, admin.proof, PRJ, { families: { DOB: 'forbidden' } })],
    ];
    for (const [what, write] of writes) assert.deepEqual(await planned(write), read, what);
    const [{ removed }] = await s.sql<Array<{ removed: boolean }>>`SELECT deleted_by = ${ADMIN} AS removed FROM core.apps WHERE app_id = ${host}`;
    assert.equal(removed, true, 'the control: each write wrote, the removal its tombstone');
});

/** The partitions of `core` a transaction's session holds a lock on, by name: a Space's, `<table>_<its key>`. */
const partitionsHeld = async (tx: Executor): Promise<string[]> => (await tx.execute<{ name: string }>(sql`SELECT c.relname AS name FROM pg_catalog.pg_locks l
    JOIN pg_catalog.pg_class c ON c.oid = l.relation WHERE l.pid = pg_catalog.pg_backend_pid() AND c.relispartition AND c.relkind = 'r'
    AND c.relnamespace = 'core'::pg_catalog.regnamespace ORDER BY 1`)).map((row) => row.name);

/** The tables the withholding writes a transaction's session holds a lock on. */
const withholdingHeld = async (tx: Executor): Promise<string[]> => (await tx.execute<{ name: string }>(sql`SELECT c.relname AS name FROM pg_catalog.pg_locks l
    JOIN pg_catalog.pg_class c ON c.oid = l.relation WHERE l.pid = pg_catalog.pg_backend_pid()
    AND c.oid IN ('core.documents'::pg_catalog.regclass, 'core.memories'::pg_catalog.regclass, 'core.vocabulary_units'::pg_catalog.regclass,
        'core.deletion_counters'::pg_catalog.regclass) ORDER BY 1`)).map((row) => row.name);

// @lesson -- red with the withholding built for a change that masks no category again, or a version's words written by a plan over every
// Space (projects.ts, updateProjectSettings; documentStages.ts, withheldWords): a project's settings changed locked each partition of each
// Space of the installation, another project's among them, four relations a Space.
test('a project\'s settings changed lock no partition of another project\'s Spaces: its records or a category left in clear build no withholding, a category masked again builds it; a withheld version\'s words lock its Space\'s partition alone', async () => {
    const world = searchWorld(s);
    const elsewhere = 'prj-administration-elsewhere';
    await world.project(elsewhere, OWNER);
    for (let i = 0; i < 4; i++) await world.space(elsewhere, `elsewhere-${i}`);
    const admin = await session(ADMIN, 'admin');
    for (const [asked, withholding] of [[{ recordExtraction: false }, []], [{ maskingOff: ['city'] }, []],
        [{ maskingOff: [] }, ['deletion_counters', 'documents', 'memories', 'vocabulary_units']]] as const) {
        await s.db.transaction(async (tx) => {
            assert.ok((await updateProjectSettings(tx, admin.proof, PRJ, asked)).settings, JSON.stringify(asked));
            assert.deepEqual([await partitionsHeld(tx), await withholdingHeld(tx)], [[], withholding], JSON.stringify(asked));
        });
    }
    const key = (project: string, space: string) => createHash('md5').update(`${project}/${space}`).digest('hex');
    await s.db.transaction(async (tx) => {
        await withheldWords(tx, PRJ, [{ spaceKey: key(PRJ, 's1'), documentId: `doc_${'a'.repeat(32)}` }], new Date(AT).toISOString());
        assert.deepEqual(await partitionsHeld(tx), [`passage_lexicon_${key(PRJ, 's1')}`]);
    });
});
