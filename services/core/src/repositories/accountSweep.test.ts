// The accounts' sweep (accountSweep.ts) on the real schema: an account's row gone once no row names it, each foreign key onto it looked for in
// every state of its row, and whatever else keeps its subject left as it was; a lot at a time from a place its caller keeps, few rows a
// transaction. A right given meanwhile -- a project made, an administrator or a member added by the product's own statements -- is given and
// holds in every order: between the sweep's read and its deletion, held before its keys' checks, and behind the deletion's lock. The sweep
// waits for no one, and no read and no key's issue for it. Each order is forced by a lock the lesson holds, seen in pg_stat_activity, never
// timed. The worker's recovery, the place it keeps and its lines are ingestWorker.test.ts's. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { connectDatabase, setArrayTypes, startupParameters, type Database } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { API_KEY_LIFETIME_DEFAULT_SECONDS } from '../schema/identity-access.ts';
import type { SessionProof } from '../session/ports.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { ACCOUNTS_AT_ONCE, sweepAccounts } from './accountSweep.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { writeProject } from './creations.ts';
import { deleteProject, DELETION_KEPT_MS, purgeDeletedProject } from './deletions.ts';
import { addAdministrator, addMember } from './people.ts';
import { apiKeyWorld, newAppId, newClientKey } from './testing/apiKeyWorld.ts';
import { sessionProof } from './testing/classesWorld.ts';
import { everyRow, standingIn } from './testing/columnScan.ts';
import { insertCode, insertFlow, insertRefreshFamily, insertRefreshToken } from './testing/edgeCredentials.ts';
import { answersHeldWithin, held, heldAt, soon } from './testing/held.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { lockWaits } from './testing/stageWorld.ts';

const AT = Date.UTC(2026, 11, 17, 12, 0, 0);
const [OWNER, PRJ, SPACE] = ['TEST-owner', 'prj-accounts', 's1'];
const WAITS = { timeout: 60_000 };

let s: ScratchDatabase;
/** The owner's session, whose proof gives the rights of the lessons. */
let owners: SessionProof;
let app = '';
before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    await searchWorld(s).project(PRJ, OWNER);
    await searchWorld(s).space(PRJ, SPACE);
    app = await apiKeyWorld(s).app(PRJ);
    owners = await sessionProof(s, OWNER, 'admin', AT);
});
after(async () => { await s?.drop(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
const account = (subject: string) => searchWorld(s).user(subject);
/** The accounts there whose subject starts so, in their order. */
const accounts = async (prefix: string) => (await s.sql<Array<{ subject: string }>>`SELECT subject FROM core.users WHERE starts_with(subject, ${prefix}) ORDER BY subject COLLATE "C"`).map((u) => u.subject);
/** The sweep from the first account past the last, each lot of it found free. */
async function swept(db: Database = s.db, limit = 100): Promise<void> {
    let after = '';
    do {
        const lot = await sweepAccounts(db, after, limit);
        assert.equal(lot.held, false, 'the table free');
        after = lot.next;
    } while (after !== '');
}

// ---------------------------------------------------------------------------------------------------------------- what names an account

const ended = (table: string, at: string, by: string | null, subject: string, column = 'subject') =>
    s.sql.unsafe(`UPDATE core.${table} SET ${at} = now()${by === null ? '' : `, ${by} = 'TEST-who-ended'`} WHERE ${column} = $1`, [subject]);
/** A project of its own, its owner another's: what a right of a person in it names, marked deleted or not. */
async function another(marked: boolean): Promise<string> {
    const projectId = `prj-${hex(6)}`;
    await searchWorld(s).project(projectId, OWNER);
    await searchWorld(s).space(projectId, SPACE);
    if (marked) await ended('projects', 'deleted_at', null, projectId, 'project_id');
    return projectId;
}
const key = (subject: string, life: { readonly expiresAt?: Date } = {}) =>
    apiKeyWorld(s).key({ projectId: PRJ, appId: app, heldBy: subject, spaceIds: [SPACE], createdAt: new Date(AT - 3_600_000), ...life });

/** What names an account, by the foreign key it does it with: its row alone, in each state a row of its table may be in. */
const NAMING: { readonly [key: string]: { readonly [state: string]: (subject: string) => Promise<unknown> } } = {
    'api_keys.held_by': {
        'a key': (who) => key(who),
        'a key revoked': async (who) => apiKeyWorld(s).revoke((await key(who)).keyId, new Date(AT)),
        'a key past its end': (who) => key(who, { expiresAt: new Date(AT - 1_800_000) }),
    },
    'cluster_members.subject': {
        'a membership': (who) => searchWorld(s).member(PRJ, SPACE, who),
        'a membership ended': async (who) => { await searchWorld(s).member(PRJ, SPACE, who); await ended('cluster_members', 'deleted_at', 'deleted_by', who); },
        'a membership of a project marked deleted': async (who) => searchWorld(s).member(await another(true), SPACE, who),
    },
    'project_admins.subject': {
        'a grant': (who) => apiKeyWorld(s).admin(PRJ, who, OWNER),
        'a grant ended': async (who) => { await apiKeyWorld(s).admin(PRJ, who, OWNER); await ended('project_admins', 'revoked_at', 'revoked_by', who); },
        'a grant of a project marked deleted': async (who) => apiKeyWorld(s).admin(await another(true), who, OWNER),
    },
    'projects.owner_id': {
        'a project': (who) => searchWorld(s).project(`prj-${hex(6)}`, who),
        'a project marked deleted': async (who) => { await searchWorld(s).project(`prj-${hex(6)}`, who); await ended('projects', 'deleted_at', null, who, 'owner_id'); },
    },
};

/** The foreign keys onto an account, as the schema holds them: the table and the column of each; those alone that refuse its deletion where asked. */
const keysOntoAccounts = async (refusing = false) => (await s.sql<Array<{ key: string }>>`SELECT r.relname || '.' || a.attname AS key FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class r ON r.oid = c.conrelid JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'core.users'::pg_catalog.regclass AND (c.confdeltype = 'r' OR ${!refusing}) ORDER BY 1`).map((row) => row.key);

type Sent = { readonly text: string; readonly params: unknown[] };
/** Where a client of a lesson's own finds the suite's database. */
function address(): string {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    return url.toString();
}
/** The statements the sweep's two steps send, each its text and its parameters, on a client of the lesson's own, what they delete kept. */
async function statementsSent(after: string, limit: number): Promise<{ readonly read: Sent; readonly deletion: Sent }> {
    const sent: Sent[] = [];
    const client = postgres(address(), { max: 1, onnotice: () => {}, connection: startupParameters(), debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    setArrayTypes(client);
    const undone = new Error('undone');
    try {
        await drizzle(client).transaction(async (tx) => {
            await sweepAccounts(tx as unknown as Database, after, limit);
            throw undone;
        });
    } catch (error) {
        if (error !== undone) throw error;
    } finally {
        await client.end({ timeout: 5 });
    }
    const of = (text: RegExp) => sent.find((one) => text.test(one.text)) ?? assert.fail(`no statement sent holds ${text}`);
    return { read: of(/^SELECT a\.subject/), deletion: of(/^DELETE FROM core\.users/) };
}

// @lesson -- red with a foreign key onto core.users that either of the sweep's statements does not look for (accountSweep.ts, unnamed): the read would hand the deletion
// an account a row names, whose key refuses its whole lot, at every recovery; the deletion, one named since the read.
test('every foreign key onto an account is looked for by the sweep\'s read and by its deletion', async () => {
    await account('TEST-sent');
    const { read, deletion } = await statementsSent('', INGEST_QUEUE_BATCH);
    const keys = await keysOntoAccounts();
    for (const [what, { text }] of Object.entries({ read, deletion })) {
        const looked = [...text.matchAll(/NOT EXISTS \(SELECT 1 FROM core\.(\w+) n WHERE n\.(\w+) = /g)].map(([, table, column]) => `${table}.${column}`).sort();
        assert.deepEqual(looked, keys, `the ${what}, and the schema's keys`);
    }
    assert.deepEqual(keys, Object.keys(NAMING), 'each with its row above, in each of its states');
    assert.deepEqual(await keysOntoAccounts(true), keys, 'each refuses an account it names: none is taken with it, whatever the sweep missed');
});

// @lesson -- red with any of the four looks left out, and with one that passes over a row ended, past its end or of a project marked deleted (accountSweep.ts, unnamed):
// the account's key refuses the deletion of its lot, every recovery, and no account of it goes.
test('an account one row alone names stays, whichever key names it and whatever state its row is in; with none it goes, and so does each once its row has gone', async () => {
    const who = (state: string) => `TEST-named-${state.replaceAll(' ', '-')}`;
    const states = Object.values(NAMING).flatMap((of) => Object.entries(of));
    for (const [state, name] of states) {
        await account(who(state));
        await name(who(state));
    }
    await account('TEST-named-by-nothing');
    await swept();
    assert.deepEqual(await accounts('TEST-named-'), states.map(([state]) => who(state)).sort(), 'the one nothing names gone alone');
    for (const key of await keysOntoAccounts()) {
        const [table, column] = key.split('.');
        await s.sql.unsafe(`DELETE FROM core.${table} WHERE starts_with(${column}, 'TEST-named-')`);
    }
    await swept();
    assert.deepEqual(await accounts('TEST-named-'), []);
});

// ------------------------------------------------------------------------------------------------------------ what else keeps its subject

const WRAP = { keyId: 'A'.repeat(43), ciphertext: new Uint8Array(60) };
const operation = () => ({ keyDigest: hex(32), fingerprint: hex(32) });
/** A project made by the session `proof` names, under an operation, in a transaction of its own: what its creation came to. */
const project = (db: Database, proof: SessionProof, projectId: string, under = operation()) =>
    db.transaction((tx) => writeProject(tx, { proof, projectId, incarnation: randomUUID(), name: 'A project', operation: under, root: WRAP }));

// @lesson -- red with a creation's receipt taken for a row that names an account, and with the receipt gone with it (accountSweep.ts, unnamed): the key of an old creation
// would make its project again. Its statement writes the account's row before it finds the receipt: the next sweep takes that one too.
test('an account whose one project is purged goes, its creation\'s receipt kept: the creation sent again makes nothing, and the row it writes goes with the next sweep', async () => {
    const [her, projectId, under] = ['TEST-creator', `prj-${hex(6)}`, operation()];
    const proof = await sessionProof(s, her, 'admin', AT);
    assert.equal((await project(s.db, proof, projectId, under)).kind, 'created');
    assert.equal((await deleteProject(s.db, proof, projectId, AT + 2_000)).deleted, true);
    await swept();
    assert.deepEqual(await accounts(her), [her], 'kept while the project marked deleted stands');
    while (await purgeDeletedProject(s.db, Date.now() + DELETION_KEPT_MS + 60_000, INGEST_QUEUE_BATCH) !== null);
    await swept();
    assert.deepEqual(await accounts(her), []);
    assert.equal((await project(s.db, proof, projectId, under)).kind, 'operation_taken');
    assert.deepEqual([(await s.sql`SELECT 1 FROM core.projects WHERE project_id = ${projectId} OR owner_id = ${her}`).length, await accounts(her)], [0, [her]], 'no project; her row written by the statement that made none');
    await swept();
    assert.deepEqual(await accounts(her), []);
});

// @lesson -- red with the sweep deleting or changing any row but an account's (accountSweep.ts): with her epoch or her barrier gone a sign-in begun before her last kill, or
// after an operator's bar, would mint a session again. Red, too, with any of those rows read as one that names the account.
test('every other row that keeps its subject stays as it was: sessions, sign-ins, epoch, barrier, audits\' lines, receipts and what it did as another\'s; given a right again, it is barred still', async () => {
    const her = 'TEST-barred';
    const store = new PostgresSessionStore(s.db);
    await account(her);
    await sessionProof(s, her, 'data', AT);
    const family = await insertRefreshFamily(s.db, { subject: her, createdAt: new Date(AT), expiresAt: new Date(AT + 86_400_000) });
    await insertRefreshToken(s.db, family, { createdAt: new Date(AT), consumed: false });
    for (const refreshFamilyId of [undefined, family]) await insertCode(s.db, { subject: her, expiresAt: new Date(AT + 60_000), ...(refreshFamilyId === undefined ? {} : { refreshFamilyId }) });
    const epoch = await store.forSubject(her, 'revoke', async (hers) => {
        await hers.revokeAll(AT + 5_000);
        await hers.bar(AT + 5_000);
        return (await hers.closeFamilies(AT + 5_000, 'revoked')).epoch;
    });
    // After the closure, which ends what she had in flight.
    await sessionProof(s, her, 'data', AT);
    await insertFlow(s.db, { subject: her, expiresAt: new Date(AT + 60_000) });
    await s.sql`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path) VALUES (${PRJ}, 'subject', ${her}, 'project_updated', 'projects', ${`projects:${PRJ}`}),
        (${PRJ}, 'subject', ${OWNER}, 'administrator_removed', 'project_admins', ${`project_admins:${her}`})`;
    await s.sql`INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind) VALUES ('prj-gone', gen_random_uuid(), 'subject', ${her}, 'project')`;
    await s.sql`INSERT INTO core.creation_receipts (made, created_by, creation_key_digest) VALUES ('project', ${her}, ${hex(32)}), ('space', ${her}, ${hex(32)})`;
    await s.sql`INSERT INTO core.apps (app_id, project_id, name, kind, created_by, idempotency_key_digest, request_fingerprint) VALUES (${newAppId()}, ${PRJ}, 'TEST', 'agent', ${her}, ${hex(32)}, ${hex(32)})`;
    const [rows, stands] = [await everyRow(s), await standingIn(s, [her])];
    await swept();
    const others = (of: Map<string, string[]>) => new Map([...of].filter(([table]) => table !== 'users'));
    assert.deepEqual(await accounts(her), []);
    assert.deepEqual(others(await everyRow(s)), others(rows), 'no row of another table changed');
    assert.deepEqual(stands, ['apps.created_by', 'audit_logs.actor_id', 'audit_logs.target_doc_path', 'authentication_barriers.subject', 'authentication_sessions.subject',
        'creation_receipts.created_by', 'deletion_audits.actor_id', 'logout_epochs.subject', 'oauth_authorizations.subject', 'oauth_codes.subject', 'oauth_refresh_families.subject', 'users.subject'],
    'the control: her subject in each of them');
    // A right given to her again writes her row anew, and opens nothing the operator closed; the end of an erasure that had closed her account finds the epoch it raised.
    await addMember(s.db, owners, PRJ, SPACE, her, AT + 6_000);
    assert.deepEqual([await accounts(her), await store.forSubject(her, 'mint', (hers) => hers.standing(0))], [[her], 'barred']);
    await s.sql`DELETE FROM core.cluster_members WHERE subject = ${her}`;
    await swept();
    assert.equal(await store.forSubject(her, 'revoke', (hers) => hers.endAccount(epoch, AT + 5_000)), true);
    assert.deepEqual([await accounts(her), (await s.sql`SELECT 1 FROM core.logout_epochs WHERE subject = ${her}`).length], [[], 0]);
});

// --------------------------------------------------------------------------------------------------------------- the lots, and their place

// @lesson -- red with a lot read from the first account whatever its place, in no order or from its place's own account, and with a full lot taken for the last or a short one
// not (accountSweep.ts, after, next): accounts are never read, or the same read for ever.
test('a lot reads the accounts past its place, up to its limit, in their order, and says where the next starts: none past the last', async () => {
    const who = (n: number) => `zz-lot-${n}`;
    for (const n of [1, 2, 3, 4, 5]) await account(who(n));
    await searchWorld(s).member(PRJ, SPACE, who(3));
    const lot = (after: string, limit = 2) => sweepAccounts(s.db, after, limit);
    assert.deepEqual([await lot('zz-lot-'), await accounts('zz-lot-')], [{ next: who(2), held: false }, [who(3), who(4), who(5)]]);
    await account(who(1));
    assert.deepEqual([await lot(who(2)), await accounts('zz-lot-')], [{ next: who(4), held: false }, [who(1), who(3), who(5)]], 'one before the place not read');
    assert.deepEqual([await lot(who(4)), await accounts('zz-lot-')], [{ next: '', held: false }, [who(1), who(3)]], 'a lot short of its limit is the last');
    assert.deepEqual(await lot('zz-lot-'), { next: who(3), held: false }, 'a lot of its limit may be');
    assert.deepEqual([await lot(who(3), 1), await accounts('zz-lot-')], [{ next: '', held: false }, [who(3)]], 'and the next finds none, its place\'s own account not read again');
});

// @lesson -- red with a lot deleting all it found (accountSweep.ts, ACCOUNTS_AT_ONCE): whoever is given a right meanwhile waits for a thousand rows' deletion. Red with the
// next lot starting past the accounts it left: they wait for the sweep's next time round.
test('a lot deletes ACCOUNTS_AT_ONCE accounts at most, whatever it found, and the next goes on from the last of them', async () => {
    const who = (n: number) => `zz-many-${String(n).padStart(4, '0')}`;
    const many = ACCOUNTS_AT_ONCE * 2 + 50;
    await s.sql`INSERT INTO core.users (subject) SELECT 'zz-many-' || lpad(n::text, 4, '0') FROM generate_series(1, ${many}::int) AS n`;
    const left: Array<readonly [string, number]> = [];
    for (let after = 'zz-many-'; after !== '';) {
        after = (await sweepAccounts(s.db, after, many + 1)).next;
        left.push([after, (await accounts('zz-many-')).length]);
    }
    assert.deepEqual(left, [[who(ACCOUNTS_AT_ONCE), many - ACCOUNTS_AT_ONCE], [who(ACCOUNTS_AT_ONCE * 2), 50], ['', 0]]);
});

test('a subject goes and comes back as it is, whatever it holds', async () => {
    const subjects = ['auth0|62f1', 'a/b/c', '100%', "o'brien", ' padded ', '{a,b}', '"quoted"', 'back\\slash', 'NULL', 'Zoë 東京 \u{1F98A}', '日', 'é'.repeat(1_024), 'x'.repeat(2_048), '"; DROP TABLE core.users; --'];
    const there = async () => (await s.sql`SELECT 1 FROM core.users WHERE subject = ANY (${subjects})`).length;
    for (const subject of subjects) await account(subject);
    assert.equal(await there(), subjects.length, 'the control: each an account');
    await swept(s.db, 3);
    assert.equal(await there(), 0);
});

// ------------------------------------------------------------------------------------------------------------------- a right given meanwhile

/** A right of each kind given to `who` on `db` by the product's own statement, whether it came to one, and the table it writes the right's row in. */
const RIGHTS: ReadonlyArray<{ readonly what: string; readonly table: string; readonly give: (db: Database, who: string) => Promise<boolean> }> = [
    { what: 'a project made', table: 'projects', give: async (db, who) => (await project(db, await sessionProof(s, who, 'admin', AT), `prj-${hex(6)}`)).kind === 'created' },
    { what: 'an administrator added', table: 'project_admins', give: async (db, who) => (await addAdministrator(db, owners, PRJ, who, AT + 2_000)).administrator !== null },
    { what: 'a member added', table: 'cluster_members', give: async (db, who) => (await addMember(db, owners, PRJ, SPACE, who, AT + 2_000)).member !== null },
];
/** Whether a live project gives `who` a right, as the product reads it, and the account its row names. */
const holds = async (who: string) => [await new PostgresSessionStore(s.db).forSubject(who, 'mint', (hers) => hers.holdsRight()), await accounts(who)];

/**
 * A right's statement held in its window, until the lesson lets it go: its account's row found there, no lock on it, its foreign keys not checked yet. A trigger on the
 * right's table waits there, its name before the keys' own (RI_ConstraintTrigger_...), since a row's triggers run in their names' order.
 */
async function heldBeforeItsKeys(t: TestContext, table: string): Promise<() => Promise<void>> {
    await s.sql.unsafe(`CREATE FUNCTION public.lesson_window() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_catalog.pg_advisory_xact_lock_shared(343); RETURN NULL; END $$;
        CREATE TRIGGER "A lesson's window" AFTER INSERT ON core.${table} FOR EACH ROW EXECUTE FUNCTION public.lesson_window()`);
    const letGo = await held(t, s.sql, (q) => q`SELECT pg_catalog.pg_advisory_xact_lock(343)`);
    return async () => {
        await letGo();
        await s.sql.unsafe(`DROP TRIGGER "A lesson's window" ON core.${table}; DROP FUNCTION public.lesson_window()`);
    };
}

// @lesson -- red with the deletion behind no lock of the table, or behind a mode a right's write passes (accountSweep.ts, SHARE ROW EXCLUSIVE): it takes the row the right has
// found and not locked, and the right is refused, 23503. Red with the lock waited for (NOWAIT): every right asked after queues behind the sweep's wait.
test('a right being given to an account nothing names yet, held before its keys are checked, is given and holds: the sweep finds the table held, leaves the account and waits for no one', WAITS, async (t) => {
    for (const { what, table, give } of RIGHTS) {
        const who = `TEST-window-${table}`;
        await account(who);
        const letGo = await heldBeforeItsKeys(t, table);
        const giving = give(s.db, who);
        await lockWaits(t, s, 1, `${what}, before its keys' checks`, giving);
        assert.deepEqual(await soon(sweepAccounts(s.db, 'TEST-window', 100)), { next: 'TEST-window', held: true }, `${what}: the lot left, its place kept`);
        await letGo();
        assert.equal(await giving, true, what);
        await swept();
        assert.deepEqual(await holds(who), [true, [who]], what);
    }
});

// @lesson -- red with a right's statement that writes no row of its account, taking it for there (people.ts, creations.ts): the deletion behind which it came had taken it, and the
// right's own key refused it.
test('a right asked of an account whose row is being deleted waits for the deletion\'s end, writes the row anew and holds', WAITS, async (t) => {
    for (const { what, table, give } of RIGHTS) {
        const who = `TEST-deleted-${table}`;
        await account(who);
        const [{ made }] = await s.sql<Array<{ made: string }>>`SELECT xmin::text AS made FROM core.users WHERE subject = ${who}`;
        const letGo = await heldAt(t, s.sql, 'users', 'DELETE');
        const sweeping = swept();
        await lockWaits(t, s, 1, 'the deletion, before its commit', sweeping);
        const giving = give(s.db, who);
        await lockWaits(t, s, 2, `${what}, behind the deletion`, giving);
        await letGo();
        await sweeping;
        assert.equal(await giving, true, what);
        assert.deepEqual(await holds(who), [true, [who]], what);
        assert.notEqual((await s.sql<Array<{ made: string }>>`SELECT xmin::text AS made FROM core.users WHERE subject = ${who}`)[0]?.made, made, `${what}: the control, another row`);
    }
});

// @lesson -- red with any look left out of the deletion, its accounts taken as the read found them, and with the two under one snapshot (accountSweep.ts, sweepAccounts): the key
// of a right given between them refused the whole lot, every account of it kept.
test('a right given between the sweep\'s read and its deletion keeps its account, whichever key names it, and the rest of the lot goes', async () => {
    for (const [key, states] of Object.entries(NAMING)) {
        const who = `TEST-between-${key.replace('.', '-')}`;
        for (const subject of [who, `${who}-nobody`]) await account(subject);
        const given = answersHeldWithin(s.db, 'SELECT a.subject', async () => { await Object.values(states)[0](who); });
        assert.equal((await sweepAccounts(given, 'TEST-between', 100)).held, false, 'the table free');
        assert.deepEqual(await accounts(who), [who], key);
    }
});

// ------------------------------------------------------------------------------------------------------------------------- what waits for what

// @lesson -- red with the lock waited for (accountSweep.ts, NOWAIT) -- every right asked after it queued behind the sweep --, and under SHARE, which two sweeps take at once and
// neither can then write under: the server ended one, a deadlock.
test('a table another transaction holds is found held at once -- by a right not committed yet, by a share of it, by another worker\'s deletion --, and no right waits behind the sweep', WAITS, async (t) => {
    const [who, other] = ['TEST-held', 'TEST-held-another'];
    const lot = { next: 'TEST-hel', held: true };
    for (const [by, taking] of [
        ['a right not committed yet', (q: postgres.TransactionSql) => q`INSERT INTO core.users (subject) VALUES (${OWNER}) ON CONFLICT DO NOTHING`],
        ['a share of it', (q: postgres.TransactionSql) => q`LOCK TABLE core.users IN SHARE MODE`],
    ] as const) {
        await account(who);
        const letGo = await held(t, s.sql, taking);
        assert.deepEqual(await soon(sweepAccounts(s.db, 'TEST-hel', 100)), lot, by);
        if (by === 'a right not committed yet') assert.equal(await soon(RIGHTS[2].give(s.db, other)), true, 'another right given meanwhile');
        await letGo();
        assert.deepEqual(await accounts(who), [who, other], `${by}: none deleted`);
    }
    const letGo = await heldAt(t, s.sql, 'users', 'DELETE');
    const sweeping = swept();
    await lockWaits(t, s, 1, 'the first deletion, before its commit', sweeping);
    assert.deepEqual(await soon(sweepAccounts(s.db, 'TEST-hel', 100)), lot, 'another worker\'s deletion');
    await letGo();
    await sweeping;
    assert.deepEqual(await accounts(who), [other]);
});

// @lesson -- red with a row's lock waited for (accountSweep.ts, SKIP LOCKED): the deletion waited for it with the table's own held, and every right of every project behind it.
test('an account whose row another transaction holds is passed over, and the rest of the lot goes; let go, the next sweep takes it', WAITS, async (t) => {
    const [one, another] = ['TEST-row-1', 'TEST-row-2'];
    for (const who of [one, another]) await account(who);
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.users WHERE subject = ${one} FOR KEY SHARE`);
    assert.deepEqual([await soon(sweepAccounts(s.db, 'TEST-row-', 2)), await accounts('TEST-row-')], [{ next: another, held: false }, [one]]);
    await letGo();
    await swept();
    assert.deepEqual(await accounts('TEST-row-'), []);
});

// @lesson -- red with the lot's own bound on its idle session out, or set once it has the lock (accountSweep.ts, SET LOCAL): a worker gone with the lock, its machine lost, held
// every right for the session's own minute, each refused at its statement's twenty seconds. Red with it left on the session, whose later transactions it would end.
test('once it has the lock a lot\'s session may stay idle five seconds, in that transaction alone', async (t) => {
    const one = connectDatabase(address(), { max: 1 });
    t.after(() => one.close());
    const idle = async (db: Database) => (await db.execute<{ bound: string }>(sql`SELECT pg_catalog.current_setting('idle_in_transaction_session_timeout') AS bound`))[0]?.bound;
    await account('TEST-idle');
    const own = await idle(one.db);
    const bounds: unknown[] = [];
    await sweepAccounts(answersHeldWithin(one.db, 'LOCK TABLE core.users', async (tx) => { bounds.push(await idle(tx)); }), 'TEST-idl', 100);
    assert.deepEqual([bounds, await idle(one.db), await accounts('TEST-idle')], [['5s'], own, []]);
    assert.equal(own, '1min', 'the control: the session\'s own');
});

// @lesson -- red with the deletion under EXCLUSIVE or ACCESS EXCLUSIVE (accountSweep.ts, SHARE ROW EXCLUSIVE): every key issued in the deployment waited for it, at its holder's row.
test('under the deletion\'s lock the accounts are read and a key is issued, neither waiting', WAITS, async (t) => {
    const holder = 'TEST-issues';
    await apiKeyWorld(s).admin(PRJ, holder, OWNER);
    const proof = await sessionProof(s, holder, 'admin', AT);
    await account('TEST-under');
    const letGo = await heldAt(t, s.sql, 'users', 'DELETE');
    const sweeping = swept();
    await lockWaits(t, s, 1, 'the deletion, before its commit', sweeping);
    const client = newClientKey();
    const issuing = new PostgresSessionStore(s.db).forSubject(holder, 'mint', (hers) => hers.delegate({
        kind: 'issue', proof, projectId: PRJ, keyId: `key_${hex(12)}`, tokenHash: bearerSecretHash(`gbk_${mintBearerSecret()}`), clientKey: { jwk: client.jwk, thumbprint: client.thumbprint },
        at: proof.at, operation: operation(), appId: app, name: null, spaceIds: [SPACE], readSpaceIds: [], operations: ['ingest'], clear: 'on_request', readClear: 'forbidden',
        expiresAt: proof.at + API_KEY_LIFETIME_DEFAULT_SECONDS * 1_000,
    }));
    const issued = await soon(issuing);
    assert.deepEqual([issued !== 'waiting' && issued.written?.heldBy, await soon(accounts(holder))], [holder, [holder]]);
    await letGo();
    await sweeping;
    assert.deepEqual(await accounts('TEST-under'), []);
});

// -------------------------------------------------------------------------------------------------------------------------------- the plans

type PlanNode = { readonly 'Node Type': string; readonly 'Relation Name'?: string; readonly 'Index Name'?: string; readonly 'Actual Rows': number; readonly 'Actual Loops': number;
    readonly 'Rows Removed by Filter'?: number; readonly Plans?: readonly PlanNode[] };
/** The accounts every key names beside the lot: three times what it reads, and fewer than the 30,000 an ANALYZE samples, so that the plans are the same from run to run. */
const OTHERS = 3_000;

/** The indexes whose first column is that of a key onto an account, as the schema holds them: any other finds a subject by reading it whole. */
const indexesOfTheKeys = async () => (await s.sql<Array<{ name: string }>>`SELECT DISTINCT x.relname AS name FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_index i ON i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1] AND i.indpred IS NULL JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
    WHERE c.contype = 'f' AND c.confrelid = 'core.users'::pg_catalog.regclass`).map((row) => row.name);

/** The tables `statement` reads but by a key's index or the accounts' own, and the most rows a scan of it gave, in a transaction rolled back; the keys' indexes dropped first where asked. */
async function reads(statement: Sent, dropped: boolean): Promise<{ readonly whole: readonly string[]; readonly most: number }> {
    const [indexes, whole, undone] = [await indexesOfTheKeys(), new Set<string>(), new Error('undone')];
    let most = 0;
    await s.sql.begin(async (q) => {
        if (dropped) await q.unsafe(`DROP INDEX ${indexes.map((name) => `core.${name}`).join(', ')}`);
        const [{ 'QUERY PLAN': [root] }] = await q.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            if (node['Relation Name'] !== undefined && /Scan/.test(node['Node Type'])) {
                if (![node, ...node.Plans ?? []].some((by) => ['users_pk', ...indexes].includes(by['Index Name'] ?? ''))) whole.add(node['Relation Name']);
                most = Math.max(most, (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops']);
            }
            for (const under of node.Plans ?? []) walk(under);
        };
        walk((root as { readonly Plan: PlanNode }).Plan);
        throw undone;
    }).catch((error: unknown) => { if (error !== undone) throw error; });
    return { whole: [...whole].sort(), most };
}

// @lesson -- red with an index of a key onto an account out of the schema, and with a look the server may answer by reading its table whole (accountSweep.ts, OFFSET 0): every lot
// read the four tables, whatever their size.
test('beside 3,000 accounts every key names, a lot reads a range of the accounts and each key\'s own index at the subject, no table whole; without those indexes it does', WAITS, async () => {
    const template = await key(OWNER);
    await s.sql`INSERT INTO core.users (subject) SELECT 'plan-' || lpad(n::text, 6, '0') FROM generate_series(1, ${OTHERS + ACCOUNTS_AT_ONCE}::int) AS n`;
    const named = s.sql`(SELECT n, 'plan-' || lpad(n::text, 6, '0') AS subject FROM generate_series(${ACCOUNTS_AT_ONCE + 1}::int, ${OTHERS + ACCOUNTS_AT_ONCE}::int) AS n) AS a`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) SELECT 'prj-plan-' || a.n, a.subject, 'A project' FROM ${named}`;
    await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) SELECT ${PRJ}, a.subject, ${OWNER} FROM ${named}`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) SELECT ${PRJ}, ${SPACE}, a.subject, ${OWNER} FROM ${named}`;
    await s.sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids, operations, held_by, created_at, expires_at, lineage_id, idempotency_key_digest, request_fingerprint)
        SELECT 'key_' || substr(md5(a.subject), 1, 24), k.project_id, k.app_id, encode(sha256(a.subject::bytea), 'hex'), k.client_key_jwk, k.client_key_thumbprint, k.space_ids, k.operations, a.subject,
            k.created_at, k.expires_at, 'key_' || substr(md5(a.subject), 1, 24), k.idempotency_key_digest, k.request_fingerprint FROM core.api_keys k, ${named} WHERE k.key_id = ${template.keyId}`;
    await s.sql`ANALYZE core.users, core.projects, core.project_admins, core.cluster_members, core.api_keys`;
    const { read, deletion } = await statementsSent('plan-', INGEST_QUEUE_BATCH);
    for (const [what, statement] of Object.entries({ read, deletion })) {
        const [indexed, bare] = [await reads(statement, false), await reads(statement, true)];
        assert.deepEqual([indexed.whole, indexed.most <= INGEST_QUEUE_BATCH], [[], true], `the ${what}: at most ${indexed.most} rows a scan`);
        assert.deepEqual(bare.whole, ['api_keys', 'cluster_members', 'project_admins', 'projects'], `the control: the ${what} without the indexes`);
    }
});
