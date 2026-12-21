// The probe of another key (sessionPredicate.ts, underAnotherKey), in the plan of each statement that carries it: what tells a stolen
// bearer's proof apart, read only where the statement found no session for the proof's key. Each statement is taken from the driver as
// it sends it, its writes undone, and run again under the server's EXPLAIN (ANALYZE), undone too: the probe, the one scan of the
// sessions whose filter reads IS DISTINCT FROM, never runs where the session is found, and runs where another key's proof finds none.
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import type { SessionProof, SessionUse } from '../session/ports.ts';
import { SESSION_KEY, boundClient } from '../session/testing/boundClient.ts';
import { readAdministrationCaller } from './administration.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readProjectCreation } from './creations.ts';
import { discoverProjects } from './discovery.ts';
import { mintEdgeChild } from './edgeTokens.ts';
import { readIngestJobUnderSession } from './ingestJobs.ts';
import { readPolicy } from './policy.ts';
import { readSpacesUnderSession } from './spaceReadFacts.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
const PRJ = 'prj-another-key';
const OWNER = 'owner-another-key';
const AT = Date.UTC(2026, 10, 29, 12, 0, 0);
const READ_AT = AT + 1_000;

/** A session of the owner's, of `use`, bound to SESSION_KEY: its proof at READ_AT under its own key, and under another's. */
async function session(use: SessionUse): Promise<{ readonly own: SessionProof; readonly another: SessionProof }> {
    const tokenHash = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    await new PostgresSessionStore(s.db).forSubject(OWNER, 'mint', (tx) => tx.insert({
        use, key: SESSION_KEY, tokenHash, createdAt: new Date(AT), expiresAt: new Date(AT + 600_000),
    }));
    const own = { tokenHash, at: READ_AT, thumbprint: SESSION_KEY.thumbprint };
    return { own, another: { ...own, thumbprint: boundClient().thumbprint } };
}

let admin: Awaited<ReturnType<typeof session>>;
let data: Awaited<ReturnType<typeof session>>;

before(async () => {
    s = await createScratchDatabase();
    const world = searchWorld(s);
    await world.project(PRJ, OWNER);
    await world.space(PRJ, 's1');
    admin = await session('admin');
    data = await session('data');
});
after(async () => { await s?.drop(); });

type PlanNode = { 'Relation Name'?: string; Filter?: string; 'Actual Loops': number; Plans?: PlanNode[] };

/**
 * What `call` answered, and the loops of each scan of the sessions that probes another key in the plan of the one statement it sent, run
 * again under EXPLAIN (ANALYZE) as the driver sent it: each in a transaction undone, on one client, whose JSON drizzle leaves as it sends it.
 */
async function probed(call: (db: Executor) => Promise<unknown>): Promise<{ readonly answer: unknown; readonly loops: number[] }> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const statements: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(url.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { statements.push({ text, params: [...params] }); } });
    const db = drizzle(client);
    const undone = new Error('undone');
    const undoing = (error: unknown) => { if (error !== undone) throw error; };
    let answer: unknown;
    const loops: number[] = [];
    try {
        await db.transaction(async (tx) => {
            answer = await call(tx);
            throw undone;
        }).catch(undoing);
        const sent = statements.filter(({ text }) => !/pg_catalog\.pg_type|^\s*(?:begin|rollback|commit)\b/i.test(text));
        assert.equal(sent.length, 1, sent.map(({ text }) => text).join('\n'));
        const [{ text, params }] = sent as [{ text: string; params: unknown[] }];
        await client.begin(async (tx) => {
            const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${text}`, params as never[]);
            const walk = (node: PlanNode) => {
                if (node['Relation Name'] === 'authentication_sessions' && /IS DISTINCT FROM/.test(node.Filter ?? '')) loops.push(node['Actual Loops']);
                for (const child of node.Plans ?? []) walk(child);
            };
            walk(root.Plan as PlanNode);
            throw undone;
        }).catch(undoing);
    } finally {
        await client.end({ timeout: 5 });
    }
    return { answer, loops };
}

/** Why a statement found no session, as each answers it: the caller's reason, or its own word for another key. */
const reasonOf = (answer: unknown): unknown => {
    if (typeof answer === 'string') return answer;
    const a = answer as Record<string, unknown>;
    if ('caller' in a) return reasonOf(a.caller);
    if ('session' in a) return a.session === null ? a.reason : 'found';
    if ('minted' in a) return a.minted === true ? 'found' : a.reason;
    if ('rotated' in a) return a.rotated === true ? 'found' : a.reason;
    if ('revoked' in a) return a.revoked === true ? 'found' : a.anotherKey === true ? 'client_proof_invalid' : 'no_live_session';
    if ('use' in a) return 'found';
    return JSON.stringify(answer);
};

// @lesson -- red with the probe in the statement whatever it finds (sessionPredicate.ts, underAnotherKey, its condition taken out):
// every request under a live session ran a second probe of the sessions' digest index, its answer read nowhere.
test('@lesson the probe of another key runs only where the statement found no session for the proof\'s key: never under a live session, once under another key\'s proof, each answering by its proof\'s key: the session under its own, client_proof_invalid under another\'s', async () => {
    const store = (db: Executor) => new PostgresSessionStore(db);
    const next = boundClient().binding;
    const statements: ReadonlyArray<readonly [string, typeof admin, (db: Executor, proof: SessionProof) => Promise<unknown>]> = [
        ['the administration\'s caller', admin, (db, proof) => readAdministrationCaller(db, proof, PRJ)],
        ['the policy\'s read, the caller a CTE of its statement', admin, (db, proof) => readPolicy(db, proof, PRJ)],
        ['a creation read again', admin, (db, proof) => readProjectCreation(db, proof, OWNER, 'c'.repeat(64))],
        ['a session\'s resolution', data, (db, proof) => store(db).resolve(proof)],
        ['a logout', data, (db, proof) => store(db).revoke(proof)],
        ['a key\'s rotation', data, (db, proof) => store(db).rotateKey(proof, next, READ_AT + 60_000)],
        ['the discovery', data, (db, proof) => discoverProjects(db, proof, { after: null, limit: 10 })],
        ['an edge child\'s mint', data, (db, proof) => mintEdgeChild(db, { mother: proof, tokenHash: bearerSecretHash(`gbe_${mintBearerSecret()}`) })],
        ['a job read under a session', data, (db, proof) => readIngestJobUnderSession(db, { projectId: PRJ, jobId: `job_${'0'.repeat(32)}` }, proof)],
        ['the Spaces\' list under a session', data, (db, proof) => readSpacesUnderSession(db, { projectId: PRJ }, proof)],
    ];
    for (const [what, proofs, call] of statements) {
        for (const [whose, proof, reason, runs] of [['its own key', proofs.own, 'found', 0], ['another key', proofs.another, 'client_proof_invalid', 1]] as const) {
            const { answer, loops } = await probed((db) => call(db, proof));
            assert.equal(reasonOf(answer), reason, `${what}, under ${whose}: ${JSON.stringify(answer)}`);
            assert.deepEqual(loops, [runs], `${what}, under ${whose}: the probe's loops`);
        }
    }
});
