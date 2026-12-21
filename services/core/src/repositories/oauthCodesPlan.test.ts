// The codes of one subject not redeemed, deleted by a kill and by the end of an erased account: neither reads a code of another subject, on a
// table past a few pages, which holds every code redeemed in a family's life. @lesson -- red with oauth_codes_unconsumed_subject_idx out of the
// schema, or with a delete that names no state of the codes: each kill reads the whole table, the kills of a deployment in a line on the logout
// clock. The suite plans the very statement each sends -- its text and its parameters, taken from the driver as it sends them, never a copy --
// beside the codes of many other subjects and three of the subject's own; reads, run in a transaction rolled back, which index the delete reads
// and what its filter removes; then runs it again with the index dropped, the reading's positive control. Needs a server, as the other suites
// here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';

let s: ScratchDatabase;
const INDEX = 'oauth_codes_unconsumed_subject_idx';
const KILLED = 'TEST-subject-killed';
/** The codes of other subjects, one each: under the 30,000 rows ANALYZE samples, so the statistics are the whole table's and the plans the same from run to run. */
const OTHERS = 20_000;
/** The killed subject's own codes not redeemed. */
const OWN = 3;
const AT = Date.UTC(2026, 10, 12, 12, 0, 0);

/** `count` codes not redeemed of `subject`, or of as many other subjects, each its own, where `subject` is null; numbered from `from`. */
async function codes(subject: string | null, from: number, count: number): Promise<void> {
    await s.sql`INSERT INTO core.oauth_codes (code_hash, subject, client_id, redirect_uri, redirect_class, resource, scope, code_challenge, created_at, expires_at, logout_order)
        SELECT pg_catalog.md5(${subject ?? 'other'} || n::text) || pg_catalog.md5('TEST' || n::text), coalesce(${subject}::text, 'TEST-code-owner-' || n),
            'https://mcp-host.suite.example/client.json', 'https://mcp-host.suite.example/callback', 'https', 'https://edge.suite.example/mcp', 'genesysbrain', repeat('A', 43),
            ${new Date(AT)}::timestamptz, ${new Date(AT + 60_000)}::timestamptz, 0
        FROM generate_series(${from}::int, ${from + count - 1}::int) AS n`;
}

before(async () => {
    s = await createScratchDatabase();
    await codes(null, 1, OTHERS);
    await s.sql`ANALYZE core.oauth_codes`;
});
after(async () => { await s?.drop(); });

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
type Read = { readonly node: string; readonly index: string | null; readonly rows: number; readonly removed: number };

/** The statement of the codes `kill` sends on the store, its text and its parameters as the driver sends them; the kill run. */
async function codesStatement(kill: (store: PostgresSessionStore) => Promise<unknown>): Promise<{ text: string; params: unknown[] }> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        await kill(new PostgresSessionStore(drizzle(client)));
    } finally {
        await client.end({ timeout: 5 });
    }
    const statements = sent.filter((x) => /"?core"?\."?oauth_codes/.test(x.text));
    assert.equal(statements.length, 1, 'one statement of the codes');
    return statements[0];
}

/** What ends a subject's codes not redeemed: a logout everywhere, and the end of an account its erasure closed. */
const KILLS: ReadonlyArray<readonly [string, (store: PostgresSessionStore) => Promise<unknown>]> = [
    ['a logout everywhere', (store) => createSubjectSessions({ store, terminator: { endSessions: async () => 'ended' }, now: () => AT }).revokeSubject(KILLED)],
    ['the end of an erased account', (store) => store.forSubject(KILLED, 'revoke', (tx) => tx.endAccount(1, AT))],
];

/** Every scan of core.oauth_codes the statement ran, with what it read, in a transaction rolled back -- the index dropped first in it, when asked. */
async function codeReads(statement: { text: string; params: unknown[] }, options: { dropped?: boolean } = {}): Promise<Read[]> {
    const reads: Read[] = [];
    const rolledBack = new Error('rolled back');
    await s.sql.begin(async (tx) => {
        if (options.dropped === true) await tx.unsafe(`DROP INDEX core.${INDEX}`);
        const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            if (node['Relation Name'] === 'oauth_codes' && /Scan/.test(node['Node Type'])) {
                // A bitmap scan reads the table by the index its child scans: the subject's codes have no statistics, as no account's has.
                const index = node['Index Name'] ?? node.Plans?.find((child) => child['Node Type'] === 'Bitmap Index Scan')?.['Index Name'] ?? null;
                const removed = (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0);
                reads.push({ node: node['Node Type'], index, rows: node['Actual Rows'] * node['Actual Loops'], removed: removed * node['Actual Loops'] });
            }
            for (const child of node.Plans ?? []) walk(child);
        };
        walk(root.Plan);
        throw rolledBack;
    }).catch((error: unknown) => { if (error !== rolledBack) throw error; });
    return reads;
}

for (const [name, kill] of KILLS) {
    test(`${name} deletes its subject's codes not redeemed by oauth_codes_unconsumed_subject_idx and, beside 20,000 others, reads no code of another subject: its own three read, none removed by a filter; with the index dropped, the same statement reads every code`, async () => {
        await codes(KILLED, 1, OWN);
        const statement = await codesStatement(kill);
        const [left] = await s.sql`SELECT count(*) FILTER (WHERE subject = ${KILLED})::int AS own, count(*)::int AS rows FROM core.oauth_codes`;
        assert.deepEqual({ ...left }, { own: 0, rows: OTHERS }, 'its subject\'s codes ended and no other');
        // The subject's codes again, for the plan: the statement as it was sent, run where they are there.
        await codes(KILLED, OWN + 1, OWN);
        const read = await codeReads(statement);
        assert.deepEqual(read.map(({ index, rows, removed }) => ({ index, rows, removed })), [{ index: INDEX, rows: OWN, removed: 0 }], 'the subject\'s codes read by the index, and no other');
        assert.match(read[0]!.node, /^(Index Scan|Bitmap Heap Scan)$/, 'read by the index, directly or through its bitmap');
        assert.deepEqual(await codeReads(statement, { dropped: true }), [{ node: 'Seq Scan', index: null, rows: OWN, removed: OTHERS }], 'the control: with no index, every code of every subject read');
        const [kept] = await s.sql`SELECT count(*)::int AS rows, (SELECT count(*)::int FROM pg_catalog.pg_indexes WHERE schemaname = 'core' AND indexname = ${INDEX}) AS indexes FROM core.oauth_codes`;
        assert.deepEqual({ ...kept }, { rows: OTHERS + OWN, indexes: 1 }, 'both rolled back');
        await s.sql`DELETE FROM core.oauth_codes WHERE subject = ${KILLED}`;
    });
}
