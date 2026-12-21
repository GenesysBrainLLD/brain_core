// The publication of a generation of a project's identities (identityGenerations.ts), on two connections of the real database: its own
// row and its links in one transaction, read whole or not at all; two publications of one project, each whole, the second after the
// first; a generation no longer current kept GENERATION_KEPT_MS at least, then deleted with its rows by a later publication, a publication
// held open past its statement shortening no bound; those from before a deletion's publication deleted once no answer reads them; a project's
// deletion, or an identity's, taking the rows it holds, its name keys among them. Every id is invented; needs a server.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ANSWER_REQUEST_MS } from '../../../../packages/masker-wire/src/index.ts';
import { DEADLINE_GRACE_MS } from '../http/server.ts';
import { CLASS_IDENTITIES_MOST, GENERATION_KEPT_MS, RETIRED_AFTER_MS, publishGeneration, retireGenerations, type IdentityLink } from './identityGenerations.ts';
import { nextStepDue } from './identitySteps.ts';
import { held } from './testing/held.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 30_000 };
let worlds = 0;

/** A project of its own and `n` identities of it, by id in their order. */
async function world(n: number): Promise<{ readonly projectId: string; readonly ids: readonly string[] }> {
    const at = ++worlds;
    const projectId = `prj_idgen${at}`;
    const owner = `TEST-owner-idgen${at}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST generations ${at}`})`;
    const ids = Array.from({ length: n }, () => randomBytes(8).toString('hex')).sort();
    for (const id of ids) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id + randomBytes(24).toString('hex')})`;
    }
    return { projectId, ids };
}

/** The current generation of a project and its links, as one statement reads them on one snapshot. */
async function current(projectId: string): Promise<{ readonly generation: number; readonly links: ReadonlyArray<readonly [string, string]> }> {
    const [row] = await s.sql<Array<{ generation: number; links: Array<[string, string]> }>>`
        WITH now AS (SELECT COALESCE(pg_catalog.max(generation), 0) AS g FROM core.identity_generations WHERE project_id = ${projectId})
        SELECT now.g::pg_catalog.int4 AS generation, COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(r.entity_id, r.root_id) ORDER BY r.entity_id)
            FROM core.identity_roots r WHERE r.project_id = ${projectId} AND r.generation = now.g), '[]'::pg_catalog.jsonb) AS links FROM now`;
    return row!;
}

/** The generations a project keeps, in their order. */
const kept = async (projectId: string): Promise<number[]> =>
    (await s.sql<Array<{ g: number }>>`SELECT generation::pg_catalog.int4 AS g FROM core.identity_generations WHERE project_id = ${projectId} ORDER BY generation`).map((r) => r.g);

function barrier(t: TestContext) {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    return { opened, open };
}

/** A publication in a transaction of the product's client, held open after it published until `finish`, then committed. */
function heldPublication(t: TestContext, projectId: string, links: readonly IdentityLink[]) {
    const gate = barrier(t);
    let ran!: (generation: number) => void;
    const published = new Promise<number>((resolve) => { ran = resolve; });
    const done = s.db.transaction(async (tx) => {
        ran(await publishGeneration(tx, projectId, links));
        await gate.opened;
    });
    done.catch(() => {});
    return { published, finish: async () => { gate.open(); await done; } };
}

const publish = (projectId: string, links: readonly IdentityLink[]) => s.db.transaction((tx) => publishGeneration(tx, projectId, links));

/** Resolves once `n` backends of this suite's database wait on a lock. */
const waiting = (t: TestContext, n: number, what: string) => heldWaitsReach(t, s.sql, s.name, n, what);

test('@lesson a publication is read whole or not at all: held before its commit, another connection reads the generation before it with its links; at its commit, the new one with all of its own', WAITS, async (t) => {
    const { projectId, ids } = await world(4);
    const [a, b, c, d] = ids as [string, string, string, string];
    assert.deepEqual(await current(projectId), { generation: 0, links: [] }, 'none published: every identity its own root');
    assert.equal(await publish(projectId, [{ id: b, root: a }]), 1);
    const held = heldPublication(t, projectId, [{ id: b, root: a }, { id: c, root: a }, { id: d, root: a }]);
    assert.equal(await held.published, 2);
    assert.deepEqual(await current(projectId), { generation: 1, links: [[b, a]] }, 'the publication half done is read by no one');
    await held.finish();
    assert.deepEqual(await current(projectId), { generation: 2, links: [[b, a], [c, a], [d, a]] });
});

test('@lesson two publications of one project at once: the second waits for the first on the project\'s lock and publishes the next generation, each whole; another project\'s are its own', WAITS, async (t) => {
    const { projectId, ids } = await world(3);
    const other = await world(2);
    const [a, b, c] = ids as [string, string, string];
    const first = heldPublication(t, projectId, [{ id: b, root: a }]);
    assert.equal(await first.published, 1);
    const second = publish(projectId, [{ id: c, root: a }]);
    await waiting(t, 1, 'the second publication, on the project\'s lock');
    assert.equal(await publish(other.projectId, [{ id: other.ids[1]!, root: other.ids[0]! }]), 1, 'another project waits on none of it');
    const [{ at }] = await s.sql<Array<{ at: string }>>`SELECT pg_catalog.clock_timestamp()::pg_catalog.text AS at`;
    await first.finish();
    assert.equal(await second, 2);
    assert.deepEqual(await current(projectId), { generation: 2, links: [[c, a]] }, 'the second\'s links alone, whole');
    const [{ after }] = await s.sql<Array<{ after: boolean }>>`SELECT published_at > ${at}::pg_catalog.timestamptz AS after FROM core.identity_generations
        WHERE project_id = ${projectId} AND generation = 2`;
    assert.equal(after, true, 'the second\'s time its statement\'s, after the lock it waited on: past the first\'s commit, which the bound counts from');
    const [one] = await s.sql<Array<{ links: Array<[string, string]> }>>`SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(entity_id, root_id)) AS links
        FROM core.identity_roots WHERE project_id = ${projectId} AND generation = 1`;
    assert.deepEqual(one!.links, [[b, a]], 'the first\'s, whole beside it');
});

test('@lesson a generation no longer current is kept GENERATION_KEPT_MS at least, then deleted with its rows by a later publication, and by nothing on its own', WAITS, async () => {
    const { projectId, ids } = await world(3);
    const [a, b, c] = ids as [string, string, string];
    await publish(projectId, [{ id: b, root: a }]);
    await publish(projectId, [{ id: c, root: a }]);
    await publish(projectId, []);
    // The clock moved by hand: the third published that long ago, under the lock, after the commit that made the first no longer current.
    const since = (ms: number) => s.sql`UPDATE core.identity_generations SET published_at = pg_catalog.clock_timestamp() - ${ms}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval
        WHERE project_id = ${projectId} AND generation = 3`;
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${projectId} AND generation IN (1, 2)`;
    await since(GENERATION_KEPT_MS - 1_000);
    await publish(projectId, []);
    assert.deepEqual(await kept(projectId), [1, 2, 3, 4], 'no longer current a second short of the bound, as a statement after its end shows: kept');
    await since(GENERATION_KEPT_MS + 1_000);
    assert.deepEqual(await kept(projectId), [1, 2, 3, 4], 'past the bound, and no publication: kept, nothing deletes it on its own');
    await publish(projectId, []);
    assert.deepEqual(await kept(projectId), [2, 3, 4, 5], 'past the bound: the next publication deletes it, and it alone');
    assert.deepEqual((await s.sql`SELECT 1 FROM core.identity_roots WHERE project_id = ${projectId} AND generation = 1`).length, 0, 'and its rows with it');
});

// @lesson -- red with a generation deleted once the one after it was published that long ago (identityGenerations.ts, gone): that
// publication's transaction held open past its statement, the generation before it read until that commit and deleted too soon.
test('@lesson a publication held open past its statement shortens no bound: the generation before it, read until its commit, is kept GENERATION_KEPT_MS from a statement after that commit', WAITS, async (t) => {
    const { projectId, ids } = await world(3);
    const [a, b, c] = ids as [string, string, string];
    await publish(projectId, [{ id: b, root: a }]);
    const held = heldPublication(t, projectId, [{ id: c, root: a }]);
    assert.equal(await held.published, 2);
    assert.deepEqual(await current(projectId), { generation: 1, links: [[b, a]] }, 'read until the commit');
    await held.finish();
    // The clock moved by hand: the second's statement ran an hour before its commit, which made the first no longer current just now.
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${projectId}`;
    await publish(projectId, []);
    assert.deepEqual(await kept(projectId), [1, 2, 3], 'no longer current since that commit: kept, whatever its publication\'s statement\'s time');
    await s.sql`UPDATE core.identity_generations SET published_at = pg_catalog.clock_timestamp() - ${GENERATION_KEPT_MS + 1_000}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval
        WHERE project_id = ${projectId} AND generation = 3`;
    await publish(projectId, []);
    assert.deepEqual(await kept(projectId), [2, 3, 4], 'past the bound from a statement after that commit: deleted');
});

// @lesson -- red with a second publication of a project in one transaction let through (identityGenerations.ts, the mark): its
// statement runs before the commit that makes the generation two below it no longer current, which the bound counts from.
test('@lesson a second publication of a project in one transaction is refused GB014, nothing of the transaction written; another project\'s beside it is its own; the next transaction publishes', WAITS, async () => {
    const { projectId, ids } = await world(3);
    const other = await world(2);
    const [a, b, c] = ids as [string, string, string];
    const codeOf = (error: unknown) => ((error as { cause?: { code?: unknown } }).cause ?? (error as { code?: unknown })).code;
    await assert.rejects(s.db.transaction(async (tx) => {
        await publishGeneration(tx, projectId, [{ id: b, root: a }]);
        await publishGeneration(tx, projectId, [{ id: c, root: a }]);
    }), (error: unknown) => codeOf(error) === 'GB014');
    assert.deepEqual(await current(projectId), { generation: 0, links: [] }, 'nothing of it written');
    assert.deepEqual(await s.db.transaction(async (tx) => [await publishGeneration(tx, projectId, [{ id: b, root: a }]),
        await publishGeneration(tx, other.projectId, [{ id: other.ids[1]!, root: other.ids[0]! }])]), [1, 1], 'two projects in one transaction');
    assert.equal(await publish(projectId, [{ id: c, root: a }]), 2, 'the next transaction: the mark is its own transaction\'s');
});

// @lesson -- red with the generations before a deletion's publication left to two later ones (retireGenerations), which a project gone quiet never makes: the
// classes and the name keys read off a document stay after it is gone; red with them deleted before the publication that serves the deletion's
// ask, or before an answer that reads one has ended; red with a project's that no deletion asked: an administrator's proposal loses its own; and red
// with the instant they are due at read by the database's clock (nextStepDue): a runner whose clock is ahead looks again at every IDENTITY_LOOK_MS.
test('the generations from before a deletion\'s publication go RETIRED_AFTER_MS after it, their rows with them and their upkeep asked; none before, none while the deletion\'s ask is not served, and none of a project no deletion asked', WAITS, async () => {
    const [deleted, quiet] = [await world(3), await world(3)];
    for (const { projectId, ids } of [deleted, quiet]) {
        await publish(projectId, [{ id: ids[1]!, root: ids[0]! }]);
        await publish(projectId, [{ id: ids[2]!, root: ids[0]! }]);
    }
    const asked = (projectId: string, served: number, deletionAsk: number | null) => s.sql`INSERT INTO core.identity_steps AS i (project_id, available_at, requested, served, deletion_ask)
        VALUES (${projectId}, now(), 2, ${served}, ${deletionAsk}) ON CONFLICT (project_id) DO UPDATE SET served = excluded.served, deletion_ask = excluded.deletion_ask`;
    const publishedAgo = (projectId: string, ms: number) => s.sql`UPDATE core.identity_generations SET published_at = pg_catalog.clock_timestamp() - ${ms}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval WHERE project_id = ${projectId}`;
    await asked(quiet.projectId, 2, null);
    await publishedAgo(quiet.projectId, 10 * RETIRED_AFTER_MS);
    await asked(deleted.projectId, 1, 2);
    await publishedAgo(deleted.projectId, 10 * RETIRED_AFTER_MS);
    assert.equal(await retireGenerations(s.db), false, 'the deletion\'s ask not served: the newest may have read what it took');
    await asked(deleted.projectId, 2, 2);
    await publishedAgo(deleted.projectId, RETIRED_AFTER_MS - 5_000);
    assert.equal(await retireGenerations(s.db), false, 'an answer may read one still');
    for (const ahead of [0, 3_600_000, -3_600_000]) {
        const clock = Date.now() + ahead;
        const due = (await nextStepDue(s.db, () => clock))! - clock;
        assert.ok(due > 0 && due <= 5_000, `the timer of a runner whose clock is ${ahead} ms ahead armed for it: ${due} ms`);
    }
    await publishedAgo(deleted.projectId, RETIRED_AFTER_MS + 1_000);
    assert.equal(await retireGenerations(s.db), true);
    assert.deepEqual([await kept(deleted.projectId), await kept(quiet.projectId)], [[2], [1, 2]]);
    assert.equal((await s.sql`SELECT 1 FROM core.identity_roots WHERE project_id = ${deleted.projectId} AND generation = 1`).length, 0, 'its rows with it');
    assert.deepEqual((await s.sql`SELECT target FROM core.upkeep_asks WHERE kind = 'root' ORDER BY target`).map((r) => r.target), ['identity_generations', 'identity_names', 'identity_roots']);
    assert.equal(await retireGenerations(s.db), false, 'owed no more');
    assert.equal(await nextStepDue(s.db, Date.now), null);
});

/** Two projects, in the order of their ids, whose generations from before a deletion are due to go. */
async function twoDue(): Promise<readonly [string, string]> {
    await s.sql`DELETE FROM core.identity_steps`;
    const both = (await Promise.all([world(3), world(3)])).sort((a, b) => (a.projectId < b.projectId ? -1 : 1));
    for (const { projectId, ids } of both) {
        for (const id of [1, 2]) await publish(projectId, [{ id: ids[id]!, root: ids[0]! }]);
        await s.sql`INSERT INTO core.identity_steps (project_id, available_at, requested, served, deletion_ask) VALUES (${projectId}, now(), 1, 1, 1)`;
        await s.sql`UPDATE core.identity_generations SET published_at = published_at - ${RETIRED_AFTER_MS + 1_000}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval WHERE project_id = ${projectId}`;
    }
    return [both[0]!.projectId, both[1]!.projectId];
}

// @lesson -- red with the lock of identities taken whatever holds it (retireGenerations, free): a person's erasure holds it and the rows of every
// generation while the masker computes, then asks her project's step, whose row the retirement held: a deadlock, which ended the one or the other. Red too
// with the first project due alone tried: one a publication or an erasure holds put off every other's, pass after pass.
test('a project whose lock of identities another transaction holds is passed over for the next one due, its step\'s row not held meanwhile; its generations go once the lock is let go', WAITS, async (t) => {
    const [first, second] = await twoDue();
    const letGo = await held(t, s.sql, async (q) => {
        await q`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(pg_catalog.json_build_array('identity', ${first}::pg_catalog.text)::pg_catalog.text, 0))`;
        await q`DELETE FROM core.identity_roots WHERE project_id = ${first}`;
    });
    assert.deepEqual([await within(retireGenerations(s.db), 5_000, 'still waiting'), await kept(first), await kept(second)], [true, [1, 2], [2]], 'the next one due, at the same pass');
    assert.deepEqual([await within(retireGenerations(s.db), 5_000, 'still waiting'), await kept(first)], [false, [1, 2]], 'none but the one held');
    await s.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${first}`;
    await letGo();
    assert.deepEqual([await retireGenerations(s.db), await kept(first)], [true, [2]]);
});

// @lesson -- red with a project's row another transaction holds waited for (retireGenerations, SKIP LOCKED): a stage's commit that asks its step, or another
// runner, held up every project's.
test('a project whose step\'s row another transaction holds is passed over: another\'s generations go at once, its own once the row is let go', WAITS, async (t) => {
    const [first, second] = await twoDue();
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.identity_steps WHERE project_id = ${first} FOR UPDATE`);
    const passed = await within(retireGenerations(s.db), 5_000, 'still waiting');
    assert.deepEqual([passed, await kept(first), await kept(second)], [true, [1, 2], [2]]);
    assert.equal(await retireGenerations(s.db), false, 'none but the one held');
    await letGo();
    assert.deepEqual([await retireGenerations(s.db), await kept(first)], [true, [2]]);
});

test('the bound a generation is kept past is the longest answer the core allows: ANSWER_REQUEST_MS and the boundary\'s grace', () => {
    assert.ok(GENERATION_KEPT_MS > ANSWER_REQUEST_MS + DEADLINE_GRACE_MS, `${GENERATION_KEPT_MS} ms against ${ANSWER_REQUEST_MS + DEADLINE_GRACE_MS}`);
    assert.ok(RETIRED_AFTER_MS >= 2 * GENERATION_KEPT_MS, 'and after a deletion\'s publication as long again, for the rest of its transaction');
});

test('a project\'s deletion takes its generations and their rows; an identity\'s takes the rows that name it, as an identity or as a root', WAITS, async () => {
    const { projectId, ids } = await world(4);
    const [a, b, c, d] = ids as [string, string, string, string];
    await publish(projectId, [{ id: b, root: a }, { id: d, root: c }]);
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${projectId} AND entity_id IN (${b}, ${c})`;
    assert.deepEqual(await current(projectId), { generation: 1, links: [] }, 'b as an identity, c as a root');
    await publish(projectId, [{ id: d, root: a }]);
    await s.sql`DELETE FROM core.projects WHERE project_id = ${projectId}`;
    const left = await s.sql`SELECT 'g' FROM core.identity_generations WHERE project_id = ${projectId} UNION ALL SELECT 'r' FROM core.identity_roots WHERE project_id = ${projectId}`;
    assert.equal(left.length, 0);
});

test('@lesson a generation\'s name keys are published with it where it is the generation they were computed for, read at it alone, deleted with it, and with the identity they name, in every generation kept', WAITS, async () => {
    // @lesson -- red with keys published at a generation another publication took meanwhile, which no question at it sends; or with a key
    // kept once the identity it names is gone: a person's erasure would leave her class's keys in a generation kept.
    const { projectId, ids } = await world(3);
    const [a, b, c] = ids as [string, string, string];
    const key = (n: number) => `nk1_${String(n).repeat(64)}`;
    const names = async () => (await s.sql<Array<{ g: number; key: string; entity: string }>>`SELECT generation::pg_catalog.int4 AS g, key, entity_id AS entity
        FROM core.identity_names WHERE project_id = ${projectId} ORDER BY generation, key`).map((r) => [r.g, r.key, r.entity]);
    const publish = (links: readonly IdentityLink[], at: number, keys: ReadonlyArray<{ key: string; entity: string }>) =>
        s.db.transaction((tx) => publishGeneration(tx, projectId, links, undefined, { at, keys }));
    await publish([{ id: b, root: a }], 1, [{ key: key(1), entity: a }, { key: key(2), entity: a }]);
    await publish([], 2, [{ key: key(1), entity: a }, { key: key(3), entity: c }]);
    assert.equal(await publish([], 2, [{ key: key(4), entity: c }]), 3, 'the control: the third generation published');
    assert.deepEqual(await names(), [[1, key(1), a], [1, key(2), a], [2, key(1), a], [2, key(3), c]], 'keys computed for the second: none in the third');
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${projectId} AND entity_id = ${a}`;
    assert.deepEqual(await names(), [[2, key(3), c]], 'the identity\'s rows taken in every generation kept, the others\' left');
    await s.sql`DELETE FROM core.identity_generations WHERE project_id = ${projectId} AND generation = 2`;
    assert.deepEqual(await names(), [], 'a generation deleted takes its rows');
    await assert.rejects(s.db.transaction((tx) => publishGeneration(tx, projectId, [], undefined, { at: 4, keys: [{ key: 'nk1_word', entity: b }] })),
        (e: unknown) => e instanceof TypeError && /nk1_ and 64 lowercase hex/.test(e.message), 'a key of no HMAC\'s form, refused before any statement');
});

test('a link is refused before any statement: an identity its own root, an identity twice, a root itself linked, an id not of 16 hex, a class past 257 identities', async () => {
    const a = '0'.repeat(16);
    const b = '1'.repeat(16);
    const c = '2'.repeat(16);
    const refused = (links: IdentityLink[], said: RegExp) => assert.rejects(publishGeneration(null as never, 'prj_none', links), (e: unknown) => e instanceof TypeError && said.test(e.message));
    await refused([{ id: a, root: a }], /its own root has no link/);
    await refused([{ id: b, root: a }, { id: b, root: c }], /one root in a generation/);
    await refused([{ id: b, root: a }, { id: c, root: b }], /a root is its own root/);
    await refused([{ id: 'B'.repeat(16), root: a }], /16 lowercase hex/);
    const under = (n: number) => Array.from({ length: n }, (_, i) => ({ id: (i + 1).toString(16).padStart(16, '0'), root: 'f'.repeat(16) }));
    await refused(under(CLASS_IDENTITIES_MOST), /at most 257 identities/);
    await assert.rejects(publishGeneration(null as never, 'prj_none', under(CLASS_IDENTITIES_MOST - 1)), (e: unknown) => !/at most/.test(String((e as Error).message)), 'a class of 257 passes the checks');
});
