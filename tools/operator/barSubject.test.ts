// The operator's bar as the operator runs it (tools/operator/barSubject.ts, the command; services/core/src/operator/barSubject.ts,
// what it writes and reads), on a real cluster, through the product's client, with the operator's credentials in DATABASE_URL:
//   - the command bars a subject who administers two projects, a session of each use, a key in each and an MCP host's refresh family:
//     every session and both keys revoked, an audit line a project naming the operator, the family closed, another subject's untouched;
//     read after the commit, the barrier 1, the live sessions, keys not revoked and families open 0; exit 0, and asked again, 0 again;
//   - the verification's controls: the bar with the keys' revocation or the families' closure taken out leaves one, and does not hold;
//   - the account counts what holds (services/core/src/repositories/edgeCredential.ts, the one predicate): a session's child minted
//     with no lock while the command's revocation is uncommitted, its row unrevoked and held nowhere, leaves the command at exit 0;
//   - a call it cannot run: no subject, no operator, a subject no row can hold, no DATABASE_URL, exit 2.
// With the keys' revocation taken out of barSubject itself, this file goes red.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { bearerSecretHash, mintBearerSecret } from '../../services/core/src/bearer/bearerSecret.ts';
import { barAndVerify, BAR_HOLDS } from '../../services/core/src/operator/barSubject.ts';
import { PostgresSessionStore } from '../../services/core/src/repositories/authenticationSessions.ts';
import { readBarAccount } from '../../services/core/src/repositories/delegation.ts';
import { liveEdgeCredential } from '../../services/core/src/repositories/edgeCredential.ts';
import { mintEdgeChild } from '../../services/core/src/repositories/edgeTokens.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { insertEdgeMcpToken, insertRefreshFamily } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { statementLog } from '../../services/core/src/repositories/testing/statementLog.ts';
import type { SessionStore, SubjectTransaction } from '../../services/core/src/session/ports.ts';
import { SESSION_KEY } from '../../services/core/src/session/testing/boundClient.ts';

const REPO = join(import.meta.dirname, '../..');
let s: ScratchDatabase;
let url = '';
const P1 = 'prj-bar-1';
const P2 = 'prj-bar-2';
const OWNER = 'owner-bar';

before(async () => {
    s = await createScratchDatabase();
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    url = u.toString();
    const world = searchWorld(s);
    await world.project(P1, OWNER);
    await world.project(P2, OWNER);
});
after(async () => { await s?.drop(); });

/**
 * A subject who administers both projects, with a session of each use, a key in each and a refresh family; and another subject's key
 * and family beside. The data session's bearer, a child's mother.
 */
async function leaver(subject: string) {
    const keys = apiKeyWorld(s);
    const at = new Date(Date.now() - 60_000);
    const keyIds: string[] = [];
    for (const project of [P1, P2]) {
        await keys.admin(project, subject, OWNER);
        keyIds.push((await keys.key({ projectId: project, appId: await keys.app(project), heldBy: subject, spaceIds: ['s1'], createdAt: at })).keyId);
    }
    const other = await keys.key({ projectId: P1, appId: await keys.app(P1), heldBy: OWNER, spaceIds: ['s1'], createdAt: at });
    const family = await insertRefreshFamily(s.db, { subject, createdAt: at, expiresAt: new Date(Date.now() + 86_400_000) });
    const otherFamily = await insertRefreshFamily(s.db, { subject: OWNER, createdAt: at, expiresAt: new Date(Date.now() + 86_400_000) });
    const store = new PostgresSessionStore(s.db);
    const mother = `gbs_${mintBearerSecret()}`;
    for (const use of ['data', 'admin'] as const) {
        await store.forSubject(subject, 'mint', (tx) => tx.insert({
            use, key: SESSION_KEY, tokenHash: bearerSecretHash(use === 'data' ? mother : `gbs_${mintBearerSecret()}`), createdAt: at, expiresAt: new Date(Date.now() + 600_000),
        }));
    }
    return { keyIds, other: other.keyId, family, otherFamily, mother };
}

/** A session's child, minted by the product's one statement from the live mother `mother` names, under its key: its bearer. */
async function child(mother: string): Promise<string> {
    const bearer = `gbe_${mintBearerSecret()}`;
    const minted = await mintEdgeChild(s.db, { mother: { tokenHash: bearerSecretHash(mother), at: Date.now(), thumbprint: SESSION_KEY.thumbprint }, tokenHash: bearerSecretHash(bearer) });
    assert.equal(minted.minted, true, 'the mint read its mother live');
    return bearer;
}

/** The refresh families named, each by whether it is closed and why. */
async function closures(...ids: string[]): Promise<Record<string, string | null>> {
    const rows = await s.sql<Array<{ id: string; reason: string | null }>>`SELECT refresh_family_id::text AS id, closed_reason AS reason FROM core.oauth_refresh_families WHERE refresh_family_id::text IN ${s.sql(ids)}`;
    return Object.fromEntries(rows.map((r) => [r.id, r.reason]));
}

/** The command as the operator runs it, its line and its exit. */
function command(args: readonly string[], env: Record<string, string | undefined> = { DATABASE_URL: url }) {
    const run = spawnSync(process.execPath, [join(REPO, 'tools/operator/barSubject.ts'), ...args], {
        encoding: 'utf8', timeout: 120_000, env: { ...process.env, DATABASE_URL: undefined, ...env } as NodeJS.ProcessEnv,
    });
    return { status: run.status, out: run.stdout.trim(), err: run.stderr.trim() };
}

/** The command started as the operator starts it, on `databaseUrl`: its line and its exit once it ends; killed with the test if it has not. */
function started(args: readonly string[], databaseUrl: string, t: TestContext): Promise<{ readonly status: number | null; readonly out: string; readonly err: string }> {
    const run = spawn(process.execPath, [join(REPO, 'tools/operator/barSubject.ts'), ...args], { env: { ...process.env, DATABASE_URL: databaseUrl } });
    t.after(() => { run.kill(); });
    let out = '';
    let err = '';
    run.stdout.setEncoding('utf8').on('data', (chunk: string) => { out += chunk; });
    run.stderr.setEncoding('utf8').on('data', (chunk: string) => { err += chunk; });
    return new Promise((resolve, reject) => {
        run.on('error', reject);
        run.on('close', (status) => resolve({ status, out: out.trim(), err: err.trim() }));
    });
}

test('the command bars the subject in every project and exits 0 with the counts 1, 0, 0, 0; asked again, 0 again; another subject\'s key and family untouched', async () => {
    const subject = 'leaver-bar';
    const { keyIds, other, family, otherFamily } = await leaver(subject);
    assert.deepEqual(await closures(family, otherFamily), { [family]: null, [otherFamily]: null }, 'the control: both families open before the bar');
    const first = command([subject, '--operator', 'owner-test']);
    assert.equal(first.status, 0, `${first.out}\n${first.err}`);
    const report = JSON.parse(first.out) as { command: string; operator: string; sessionsRevoked: number; account: Record<string, number>; holds: boolean };
    assert.deepEqual([report.command, report.operator, report.sessionsRevoked, report.account, report.holds], ['bar-subject', 'owner-test', 2, { ...BAR_HOLDS }, true]);
    const states = await s.sql<Array<{ key_id: string; revoked: boolean }>>`SELECT key_id, revoked_at IS NOT NULL AS revoked FROM core.api_keys WHERE key_id IN ${s.sql([...keyIds, other])}`;
    assert.deepEqual(Object.fromEntries(states.map((r) => [r.key_id, r.revoked])), { [keyIds[0]!]: true, [keyIds[1]!]: true, [other]: false });
    const lines = await s.sql<Array<{ project_id: string; actor_kind: string; actor_id: string; action: string }>>`
        SELECT project_id, actor_kind, actor_id, action FROM core.audit_logs WHERE target_doc_path = ${`api_keys:held_by:${subject}`} ORDER BY project_id`;
    assert.deepEqual(lines.map((l) => ({ ...l })), [P1, P2].map((project_id) => ({ project_id, actor_kind: 'system', actor_id: 'owner-test', action: 'api_keys_revoked_held_by' })),
        'an audit line a project, naming the operator');
    assert.deepEqual(await closures(family, otherFamily), { [family]: 'barred', [otherFamily]: null }, "the subject's family closed by the bar, another's untouched");
    const again = command([subject, '--operator', 'owner-test']);
    assert.equal(again.status, 0);
    assert.equal((JSON.parse(again.out) as { sessionsRevoked: number }).sessionsRevoked, 0);
});

test('the verification\'s control: the bar with the keys\' revocation taken out leaves a key, and the verification says it did not hold', async () => {
    const subject = 'leaver-bar-control';
    await leaver(subject);
    const real = new PostgresSessionStore(s.db);
    // The mutation, made in a store of the suite's: every step of the bar but the keys' revocation.
    const withoutKeys: Pick<SessionStore, 'forSubject' | 'readmit'> = {
        readmit: (x) => real.readmit(x),
        forSubject: (x, lock, work) => real.forSubject(x, lock, (tx) => work(new Proxy(tx, {
            get(target, prop, receiver) {
                if (prop === 'revokeKeys') return async () => 0;
                const value: unknown = Reflect.get(target, prop, receiver);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        }) as SubjectTransaction)),
    };
    const report = await barAndVerify(s.db, subject, 'owner-test', Date.now, withoutKeys);
    assert.deepEqual([report.holds, report.account.keysNotRevoked, report.account.barriers, report.account.liveSessions], [false, 2, 1, 0]);
    // And the command, run then, revokes them and holds.
    assert.equal(command([subject, '--operator', 'owner-test']).status, 0);
});

test("the verification's control of the families: the bar with the families' closure taken out leaves one open, and the verification says it did not hold", async () => {
    const subject = 'leaver-bar-family-control';
    const { family } = await leaver(subject);
    const real = new PostgresSessionStore(s.db);
    const withoutFamilies: Pick<SessionStore, 'forSubject' | 'readmit'> = {
        readmit: (x) => real.readmit(x),
        forSubject: (x, lock, work) => real.forSubject(x, lock, (tx) => work(new Proxy(tx, {
            get(target, prop, receiver) {
                if (prop === 'closeFamilies') return async () => 0;
                const value: unknown = Reflect.get(target, prop, receiver);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        }) as SubjectTransaction)),
    };
    const report = await barAndVerify(s.db, subject, 'owner-test', Date.now, withoutFamilies);
    assert.deepEqual([report.holds, report.account.familiesOpen, report.account.keysNotRevoked, report.account.barriers], [false, 1, 0, 1]);
    assert.deepEqual(await closures(family), { [family]: null });
    // And the command, run then, closes it and holds.
    assert.equal(command([subject, '--operator', 'owner-test']).status, 0);
    assert.deepEqual(await closures(family), { [family]: 'barred' });
});

// @lesson -- red with the account counting the subject's rows not revoked and not ended: a session's child minted with no lock while
// the bar's revocation is in flight (services/core/src/repositories/edgeTokens.ts) -- its row unrevoked, its mother revoked, held
// nowhere -- makes the command exit 1.
test('@lesson a child minted while the command\'s revocation is uncommitted, its mother read live, is no live session of the account: the command holds, exit 0, the child\'s row unrevoked and held nowhere', { timeout: 120_000 }, async (t) => {
    const subject = 'leaver-bar-race';
    const { keyIds, mother } = await leaver(subject);
    // A transaction of the suite's holds one of the subject's keys: the command's revocation of the keys waits on it, its sessions'
    // revocation done before it and uncommitted.
    const held = await s.sql.reserve();
    let open = false;
    t.after(async () => {
        if (open) await held`ROLLBACK`;
        held.release();
    });
    await held`BEGIN`;
    open = true;
    await held`SELECT 1 FROM core.api_keys WHERE key_id = ${keyIds[0] as string} FOR UPDATE`;
    // The command on the server's own statement log, which says when the keys' revocation has been sent.
    const log = await statementLog(url);
    t.after(() => log.close());
    const run = started([subject, '--operator', 'owner-test'], log.url, t);
    await log.until((statements) => statements.some((text) => /UPDATE core\.api_keys k SET revoked_at/.test(text)));
    const minted = await child(mother);
    await held`COMMIT`;
    open = false;
    const { status, out, err } = await run;
    const report = JSON.parse(out) as { account: Record<string, number>; holds: boolean };
    assert.deepEqual([status, report.account, report.holds], [0, { ...BAR_HOLDS }, true], `${out}\n${err}`);
    // The account read again after the bar's COMMIT in its one statement, the predicate in it.
    const sent = log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
    const read = sent.slice(sent.findLastIndex((text) => /^commit\b/i.test(text)) + 1);
    assert.equal(read.length, 1, 'the account, one statement');
    assert.match(read[0] as string, /core\.authentication_barriers[\s\S]*edge_mother[\s\S]*core\.oauth_refresh_families/);
    // The child as the race left it: its row unrevoked, read through its revoked mother, held nowhere.
    const rows = await s.sql<Array<{ revoked: boolean }>>`SELECT revoked_at IS NOT NULL AS revoked FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(minted)}`;
    assert.deepEqual(rows.map((r) => r.revoked), [false], 'the child minted after the revocation, its row left as it was written');
    assert.equal((await liveEdgeCredential(s.db, { tokenHash: bearerSecretHash(minted), at: Date.now(), audience: 'edge-rest' })).length, 0, 'held nowhere');
});

test('the account counts what holds: a bound session by its row; a child while its mother is live, an MCP host\'s gbe_ while its family is open; neither through a mother logged out or a family closed, their rows as they were', async () => {
    const subject = 'holder-account';
    const { family, mother } = await leaver(subject);
    await child(mother);
    const at = Date.now();
    const life = { subject, createdAt: new Date(at - 60_000), expiresAt: new Date(at + 600_000) };
    await insertEdgeMcpToken(s.db, family, { ...life, tokenHash: bearerSecretHash(`gbe_${mintBearerSecret()}`) });
    const closed = await insertRefreshFamily(s.db, { subject, createdAt: new Date(at - 60_000), expiresAt: new Date(at + 86_400_000), closedAt: new Date(at - 30_000), closedReason: 'reuse' });
    await insertEdgeMcpToken(s.db, closed, { ...life, tokenHash: bearerSecretHash(`gbe_${mintBearerSecret()}`) });
    assert.equal((await readBarAccount(s.db, subject, Date.now())).liveSessions, 4, "the two bound sessions, the live mother's child, the open family's gbe_; not the closed family's");
    // The mother logged out, her row alone, as the logout writes it: her child's row is left as it was.
    assert.equal((await new PostgresSessionStore(s.db).revoke({ tokenHash: bearerSecretHash(mother), at: Date.now(), thumbprint: SESSION_KEY.thumbprint })).revoked, true);
    assert.equal((await readBarAccount(s.db, subject, Date.now())).liveSessions, 2, "the administrator's session and the open family's gbe_: the child read through its mother, revoked");
});

test('a call the command cannot run exits 2: no subject, no operator, a subject no row can hold, no DATABASE_URL', () => {
    assert.equal(command([]).status, 2);
    assert.equal(command(['someone']).status, 2);
    assert.equal(command(['someone', '--operator']).status, 2);
    assert.equal(command([' ', '--operator', 'owner-test']).status, 2);
    assert.equal(command(['someone', '--operator', 'owner-test'], { DATABASE_URL: undefined }).status, 2);
});
