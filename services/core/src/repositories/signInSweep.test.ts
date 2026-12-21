// The sweep of the sign-ins' rows (signInSweep.ts) on the real schema: each kind gone once nothing reads it past its end and not a millisecond
// before, by the clock of the replicas that stamped it, its waits those of its readers -- an account's erasure that waits for the attempts a flow
// began, the request that presented a code or a refresh at its last instant, a closure of a compromise that must find a session's key --; a lot of
// each table at a time, the oldest end first, a row after those that name it; a row another transaction holds passed over; each read a range of its
// index. A replay while its family lives is authorizationServer.test.ts's, the worker's recovery ingestWorker.test.ts's. Needs a server.

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { TOKEN_ADMITTED_AGAIN_SECONDS_MAX } from '../../../../packages/auth-server/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../http/server.ts';
import { OAUTH_CODE_LIFETIME_SECONDS, REFRESH_FAMILY_LIFETIME_SECONDS } from '../schema/index.ts';
import { createSessionMint } from '../session/mint.ts';
import { boundClient, SESSION_KEY } from '../session/testing/boundClient.ts';
import { identityProvider } from '../session/testing/identityProvider.ts';
import { INGEST_JOB_LEASE_MARGIN_MS } from '../worker/ingestWorker.ts';
import { attemptsOver, sessionsReadUntil } from './accountErasure.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { sweepSignIns } from './signInSweep.ts';
import { insertCode, insertEdgeChild, insertEdgeMcpToken, insertFlow, insertRefreshFamily, insertRefreshToken } from './testing/edgeCredentials.ts';
import { held, soon } from './testing/held.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });
beforeEach(async () => {
    await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.oauth_refresh_families; DELETE FROM core.oauth_codes; DELETE FROM core.oauth_authorizations`.simple();
});

const WAITS = { timeout: 60_000 };
const AT = Date.UTC(2026, 11, 10, 12, 0, 0);
const WEEK = REFRESH_FAMILY_LIFETIME_SECONDS * 1_000;
const READERS = { requestMs: REQUEST_LIFE_MS, longestMs: LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS, clocksMs: INGEST_JOB_LEASE_MARGIN_MS };
/** How long past its end each kind is still read: what its readers add up to, written here from each of them. */
const READ = {
    flow: OAUTH_CODE_LIFETIME_SECONDS * 1_000 + READERS.requestMs + READERS.clocksMs,
    grant: READERS.requestMs + READERS.clocksMs,
    session: TOKEN_ADMITTED_AGAIN_SECONDS_MAX * 1_000 + READERS.longestMs + READERS.clocksMs,
};
const HER = 'TEST-swept';

const at = (ms: number) => new Date(ms);
const row = (ends: number, lives: number) => ({ tokenHash: bearerSecretHash(mintBearerSecret()), subject: HER, createdAt: at(ends - lives), expiresAt: at(ends) });
/** A session of an hour that ends at `ends`, bound to the suite's key; its child and a host's credential, a quarter of an hour each; a family of a week. */
const session = (ends: number) => new PostgresSessionStore(s.db).forSubject(HER, 'mint', (tx) => tx.insert({ ...row(ends, 3_600_000), use: 'data', key: SESSION_KEY }));
const child = (mother: string, ends: number) => insertEdgeChild(s.db, mother, row(ends, 900_000));
const credential = (family: string, ends: number) => insertEdgeMcpToken(s.db, family, row(ends, 900_000));
const family = (ends: number) => insertRefreshFamily(s.db, { subject: HER, createdAt: at(ends - WEEK), expiresAt: at(ends) });
const flow = (ends: number, subject: string | null = HER) => insertFlow(s.db, { subject, expiresAt: at(ends) });
/** A code that ends at `ends`, not redeemed; or the one the family `refreshFamilyId` was made from. */
const code = (ends: number, refreshFamilyId?: string) => insertCode(s.db, { subject: HER, expiresAt: at(ends), ...(refreshFamilyId === undefined ? {} : { refreshFamilyId }) });
const token = (refreshFamilyId: string, ends: number, consumed: boolean) => insertRefreshToken(s.db, refreshFamilyId, { createdAt: at(ends - WEEK), consumed });

const sweep = (ms: number, limit = 100) => sweepSignIns(s.db, ms, READERS, limit);
/** The sweep run until a lot takes nothing, as the worker's recovery runs it. */
const swept = async (ms: number) => { while (await sweep(ms) > 0); };

/** The key of every row of the sign-ins there. */
async function there(): Promise<Set<string>> {
    const rows = await s.sql<Array<{ id: string }>>`SELECT authorization_id::text AS id FROM core.oauth_authorizations UNION ALL SELECT code_hash FROM core.oauth_codes
        UNION ALL SELECT refresh_token_hash FROM core.oauth_refresh_tokens UNION ALL SELECT refresh_family_id::text FROM core.oauth_refresh_families
        UNION ALL SELECT session_id::text FROM core.authentication_sessions`;
    return new Set(rows.map((r) => r.id));
}
/** The names of `planted`, those of the rows there. */
const named = async (planted: ReadonlyMap<string, string>) => {
    const left = await there();
    return [...planted].filter(([id]) => left.has(id)).map(([, name]) => name).sort();
};

// @lesson -- red with any part of a wait left out (signInSweep.ts, readPastEnd): a flow gone while the code of its last instant could be redeemed, a code or a family
// under the request that presented it, a session under the longest one or the closure that must find its key, each by a clock ahead; and red with a kind kept past it.
test('each kind goes once nothing reads it past its end, and not a millisecond before: a flow, of no one yet or signed in; a code not redeemed; a family with its tokens and the code it was made from; a session and its child', async () => {
    const planted = new Map<string, string>();
    for (const [name, early] of [['past', 0], ['a millisecond short', 1]] as const) {
        const ends = { flow: AT - READ.flow + early, grant: AT - READ.grant + early, session: AT - READ.session + early };
        const grant = await family(ends.grant);
        const mother = await session(ends.session);
        for (const [kind, id] of [
            ['flow of no one', await flow(ends.flow, null)], ['flow', await flow(ends.flow)], ['code', await code(ends.grant)], ['family', grant],
            ['its code', await code(ends.grant - WEEK + 60_000, grant)], ['its consumed token', await token(grant, ends.grant, true)], ['its token', await token(grant, ends.grant, false)],
            ['session', mother], ['child', await child(mother, ends.session)],
        ] as const) planted.set(id, `${kind}, ${name}`);
    }
    await swept(AT);
    const short = [...planted.values()].filter((name) => name.endsWith('short')).sort();
    assert.equal(short.length, 9, 'the control: one of each planted');
    assert.deepEqual(await named(planted), short, 'every row whose end is not past its reading, and no other');
    await swept(AT + 1);
    assert.deepEqual(await named(planted), [], 'a millisecond later, those too');
});

// @lesson -- red with the sweep's wait for a flow shorter than the erasure's (signInSweep.ts, readPastEnd; accountErasure.ts, attemptsOver): the erasure of an account
// read no flow where one had gone early, deleted her epoch, and the code that flow minted at its end signed her in; and so with a session's (sessionsReadUntil).
test('a flow or a session an account\'s erasure waits for is there until the wait is over, and goes at that instant', async () => {
    for (const [plant, until] of [
        [() => flow(AT + 59_000, null), () => attemptsOver(s.db, HER, AT, { drainMs: 0, ...READERS })],
        [() => session(AT - 1_000), () => sessionsReadUntil(s.db, HER, AT, READERS)],
    ] as const) {
        const waited = await plant();
        const over = await until();
        assert.ok(over > AT + READERS.clocksMs, 'the control: the erasure waits for it');
        assert.deepEqual([await sweep(over - 1), (await there()).has(waited)], [0, true], 'to the last instant');
        assert.deepEqual([await sweep(over), (await there()).has(waited)], [1, false]);
    }
});

// @lesson -- red with a session's wait counted without the life of the provider's token (signInSweep.ts, readPastEnd): a short session's row goes while its token is
// still admitted, and whoever holds that token and its key closes a compromise under it, every other session of hers revoked and theirs the one left.
test('the key of a session past its end is refused to a closure of a compromise for as long as the provider\'s token for it is admitted, whatever the sweep took', WAITS, async () => {
    const clock = { ms: AT };
    const idp = await identityProvider({ now: () => clock.ms });
    const mint = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store: new PostgresSessionStore(s.db), now: () => clock.ms, lifetimeSeconds: 60 });
    const client = boundClient();
    const providers = await idp.token(HER, { claims: { nonce: client.nonce } });
    assert.ok((await mint.mint(providers, { binding: client.binding })).ok, 'the control: a session of a minute');
    const answers: string[] = [];
    for (let minute = 1; minute <= 11; minute += 1) {
        clock.ms = AT + minute * 60_000;
        await swept(clock.ms + READERS.clocksMs);
        const closure = await mint.mint(providers, { binding: client.binding, closeCompromise: true });
        answers.push(closure.ok ? 'let in' : closure.reason);
    }
    assert.deepEqual(answers, [...Array<string>(9).fill('exchange_key_not_new'), 'expired', 'expired'], 'the key held to the token\'s ten minutes, by a sweep as far ahead as two clocks may be');
});

// @lesson -- red with the batch left out of any table, or the order of the ends; red with a family deleted with tokens left, or a session with children left
// (signInSweep.ts, families, sessions): their keys' cascade took in one statement every row a host's renewals or a session's children had left.
test('a lot of each table at a time, the oldest end first, and a row only once nothing names it: a family after its tokens and its credentials, its one code with it; a session after its children', async () => {
    const planted = new Map<string, string>();
    for (const n of [2, 5, 1, 4, 3]) planted.set(await flow(AT - READ.flow - n * 1_000), `flow ${n}`);
    for (const n of [1, 3, 2]) planted.set(await code(AT - READ.grant - n * 1_000), `code ${n}`);
    const ends = AT - READ.session - 7_200_000;
    // Three families, the first to end made last: three tokens of it, one of the second, none of the third.
    const [third, second, first] = [await family(ends + 2_000), await family(ends + 1_000), await family(ends)];
    planted.set(await token(second, ends, false), 'token of the second').set(third, 'third family').set(second, 'second family').set(first, 'first family');
    planted.set(await code(ends - WEEK + 60_000, first), 'its code').set(await credential(first, ends), 'credential');
    for (const consumed of [true, true, false]) planted.set(await token(first, ends, consumed), 'token');
    const mother = await session(ends + 3_000);
    planted.set(mother, 'mother');
    for (const n of [2, 3, 1]) planted.set(await child(mother, ends + n * 1_000), `child ${n}`);
    const lots: string[][] = [];
    const counts: number[] = [];
    // Planned to read no index in its order, so that the order of the ends is the statement's own.
    const lot = () => s.db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL enable_indexscan = off`);
        return sweepSignIns(tx, AT, READERS, 2);
    });
    for (let left = await named(planted); ;) {
        counts.push(await lot());
        const now = await named(planted);
        const gone = [...left];
        for (const name of now) gone.splice(gone.indexOf(name), 1);
        lots.push(gone);
        left = now;
        if (counts.at(-1) === 0) break;
    }
    assert.deepEqual(lots, [['child 1', 'code 2', 'code 3', 'credential', 'flow 4', 'flow 5', 'token', 'token'],
        ['child 2', 'child 3', 'code 1', 'flow 2', 'flow 3', 'token', 'token of the second'], ['first family', 'flow 1', 'its code', 'mother', 'second family'], ['third family'], []]);
    assert.deepEqual(counts, [8, 7, 4, 1, 0], 'how many each lot deleted, the code a family\'s key takes with it aside');
});

// @lesson -- red with a family deleted while a credential names it (signInSweep.ts, families): its key's cascade takes the credential of its last quarter of an hour
// before its own wait is over, and waits for whoever holds that row with the family's held.
test('a family whose last credential is still kept waits for it, its tokens gone; and goes with the code it was made from once that has', async () => {
    const ends = AT - READ.grant;
    const grant = await family(ends);
    const planted = new Map([[grant, 'family'], [await code(ends - WEEK + 60_000, grant), 'its code'], [await token(grant, ends, false), 'token'], [await credential(grant, ends), 'credential']]);
    await swept(AT);
    assert.deepEqual(await named(planted), ['credential', 'family', 'its code']);
    await swept(ends + READ.session);
    assert.deepEqual(await named(planted), []);
});

// @lesson -- red with a key onto a table of the sign-ins the sweep does not look for (signInSweep.ts, families, sessions): its cascade would take rows past the batch, and wait
// for whoever holds one.
test('the keys onto the sign-ins\' rows are those the sweep takes first, and a family\'s one code, left to its key', async () => {
    const keys = await s.sql<Array<{ named: string }>>`SELECT c.conrelid::regclass || ' -> ' || c.confrelid::regclass AS named FROM pg_catalog.pg_constraint c WHERE c.contype = 'f'
        AND c.confrelid IN ('core.oauth_authorizations'::regclass, 'core.oauth_codes'::regclass, 'core.oauth_refresh_tokens'::regclass, 'core.oauth_refresh_families'::regclass,
            'core.authentication_sessions'::regclass) ORDER BY 1`;
    assert.deepEqual(keys.map((key) => key.named.replaceAll('core.', '')), ['authentication_sessions -> authentication_sessions', 'authentication_sessions -> oauth_refresh_families',
        'oauth_codes -> oauth_refresh_families', 'oauth_refresh_tokens -> oauth_refresh_families']);
});

// @lesson -- red with a row's lock waited for (signInSweep.ts, SKIP LOCKED), of any table: a kill that holds one row of its subject's and waits for the next met a sweep
// that held that one and waited for the first, and the server ended either.
test('a row another transaction holds is passed over, of any table, and the sweep waits for none; let go, the next takes it', WAITS, async (t) => {
    const ends = AT - READ.session - 1_000;
    for (const [table, key, plant] of [
        ['oauth_authorizations', 'authorization_id', () => flow(ends)], ['oauth_codes', 'code_hash', () => code(ends)],
        ['oauth_refresh_tokens', 'refresh_token_hash', async () => token(await family(ends), ends, false)], ['oauth_refresh_families', 'refresh_family_id', () => family(ends)],
        ['authentication_sessions', 'session_id', () => session(ends)],
    ] as const) {
        const [one, another] = [await plant(), await plant()];
        const letGo = await held(t, s.sql, (q) => q.unsafe(`SELECT 1 FROM core.${table} WHERE ${key}::text = $1 FOR UPDATE`, [one]));
        const taken = await soon((async () => { await swept(AT); return 'swept'; })());
        const left = await there();
        assert.deepEqual([taken, left.has(one), left.has(another)], ['swept', true, false], `${table}: the one held passed over, the other taken`);
        await letGo();
        await swept(AT);
        assert.equal((await there()).size, 0, `${table}: let go, taken`);
    }
});

// ------------------------------------------------------------------------------------------------ the plan

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
const ENDS = ['authentication_sessions_expires_at_idx', 'oauth_authorizations_expires_at_idx', 'oauth_codes_unconsumed_expires_at_idx', 'oauth_refresh_families_expires_at_idx'];
/** The rows of others each table holds beside the swept, under the 30,000 an ANALYZE samples, so the plans are the same from run to run; and the swept, a lot. */
const [OTHERS, PAST] = [20_000, 1_000];

/** The sweep's statement as the driver sends it, its text and its parameters. */
async function sweepsStatement(): Promise<{ text: string; params: unknown[] }> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        assert.equal(await sweepSignIns(drizzle(client), AT, READERS, PAST), 0, 'nothing past its reading yet');
    } finally {
        await client.end({ timeout: 5 });
    }
    return sent.filter((x) => /core\.oauth_codes/.test(x.text))[0]!;
}

/** A scan the statement ran: its table, its node, the index it read, the rows it read and those it removed. */
type Scan = { readonly table: string; readonly node: string; readonly index: string | null; readonly rows: number; readonly removed: number };

/** Every scan of a sign-ins' table the statement runs, in a transaction rolled back, the four indexes on an end dropped first where asked. */
async function scans(statement: { text: string; params: unknown[] }, dropped = false): Promise<Scan[]> {
    const found: Scan[] = [];
    const rolledBack = new Error('rolled back');
    await s.sql.begin(async (q) => {
        if (dropped) for (const index of ENDS) await q.unsafe(`DROP INDEX core.${index}`);
        const [{ 'QUERY PLAN': [root] }] = await q.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            if (node['Relation Name'] !== undefined && /Scan/.test(node['Node Type'])) {
                // A bitmap scan reads the table by the index its child scans.
                const index = node['Index Name'] ?? node.Plans?.find((under) => under['Node Type'] === 'Bitmap Index Scan')?.['Index Name'] ?? null;
                const removed = (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0);
                found.push({ table: node['Relation Name'], node: node['Node Type'], index, rows: node['Actual Rows'] * node['Actual Loops'], removed: removed * node['Actual Loops'] });
            }
            for (const under of node.Plans ?? []) walk(under);
        };
        walk(root.Plan);
        throw rolledBack;
    }).catch((error: unknown) => { if (error !== rolledBack) throw error; });
    return found;
}

// @lesson -- red with one of the four indexes out of the schema, and with any look for a row that names another written as a join (signInSweep.ts, OFFSET 0): a lot reads a table
// whole, every five minutes, whatever is past its end.
test('each lot reads a range of the index on each table\'s end and, beside 20,000 rows of others a table, no row but those past their reading; without the indexes it reads the tables whole', WAITS, async () => {
    /** `n` flows, families, unredeemed codes and sessions of `who`, each its own subject's and ending at `ends`; a token and a credential of every other family. */
    const plant = async (who: string, n: number, ends: number) => {
        const digest = (kind: string) => s.sql`encode(sha256(convert_to(${`${who}-${kind}-`} || i, 'UTF8')), 'hex')`;
        const subject = s.sql`${`TEST-${who}-`} || i`;
        const [starts, end] = [at(ends - 60_000), at(ends)];
        const asked = s.sql`'https://h.example/back', 'https', 'https://e.example/mcp', 'genesysbrain', repeat('a', 43), ${starts}::timestamptz, ${end}::timestamptz, 0`;
        await s.sql`INSERT INTO core.oauth_authorizations (state_hash, client_id, client_name, provider_code_verifier, provider_nonce, redirect_uri, redirect_class, resource, scope,
                code_challenge, created_at, expires_at, logout_order)
            SELECT ${digest('flow')}, 'https://h.example/c.json', 'TEST', repeat('v', 43), repeat('n', 43), ${asked} FROM generate_series(1, ${n}::int) AS i`;
        await s.sql`INSERT INTO core.oauth_codes (code_hash, subject, client_id, redirect_uri, redirect_class, resource, scope, code_challenge, created_at, expires_at, logout_order)
            SELECT ${digest('code')}, ${subject}, 'https://h.example/c.json', ${asked} FROM generate_series(1, ${n}::int) AS i`;
        await s.sql`WITH family AS (
                INSERT INTO core.oauth_refresh_families (subject, client_id, redirect_class, resource, scope, created_at, renewed_at, expires_at)
                SELECT ${subject}, 'https://h.example/c.json', 'https', 'https://e.example/mcp', 'genesysbrain', ${starts}, ${starts}, ${end} FROM generate_series(1, ${n}::int) AS i
                RETURNING refresh_family_id, subject),
            named AS (SELECT refresh_family_id AS id, subject, row_number() OVER () AS i FROM family),
            token AS (INSERT INTO core.oauth_refresh_tokens (refresh_token_hash, refresh_family_id, created_at) SELECT ${digest('token')}, id, ${starts}::timestamptz FROM named WHERE i % 2 = 0)
            INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, audience, refresh_family_id)
            SELECT ${digest('credential')}, subject, ${at(AT)}, ${at(AT + 60_000)}, 'unbound', 'data', 'edge-mcp', id FROM named WHERE i % 2 = 0`;
        await s.sql`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, client_key_jwk, client_key_thumbprint, minted_key_thumbprint)
            SELECT ${digest('session')}, ${subject}, ${starts}, ${end}, 'bound', 'data', ${s.sql.json(SESSION_KEY.jwk as never)}, ${SESSION_KEY.thumbprint}, ${SESSION_KEY.thumbprint}
            FROM generate_series(1, ${n}::int) AS i`;
    };
    await plant('other', OTHERS, AT);
    const statement = await sweepsStatement();
    await plant('past', PAST, AT - READ.session - 1_000);
    await s.sql`ANALYZE core.oauth_authorizations, core.oauth_codes, core.oauth_refresh_families, core.oauth_refresh_tokens, core.authentication_sessions`;
    const read = await scans(statement);
    assert.deepEqual([...new Set(read.flatMap((one) => (one.index !== null && ENDS.includes(one.index) ? [one.index] : [])))].sort(), ENDS, 'each end read by its index');
    assert.deepEqual(read.filter((one) => one.node === 'Seq Scan' || one.rows + one.removed > PAST), [], 'no scan reads a row of another\'s');
    const whole = new Set((await scans(statement, true)).filter((one) => one.node === 'Seq Scan' && one.removed >= OTHERS).map((one) => one.table));
    assert.deepEqual([...whole].sort(), ['authentication_sessions', 'oauth_authorizations', 'oauth_codes', 'oauth_refresh_families'], 'the control: without them, each table whole');
});
