// The queue of a project's identity steps and a slice's write (identitySteps.ts, stepAsks.ts), on the real database: an ask counted on
// the project's one row, served by the publication that answers it; the oldest availability claimed under a lease no other claim takes
// until it passes; two projects served in turn, a slice put back behind the other; a slice fenced by the mark it read and by its lease,
// kept and put back past its budget, its next slices reading again the documents its first read, and published only where the inputs
// read again under the lock are those it computed from, or those with documents added since; a read counted, before it is made, on what
// it holds alone; a failure paused and counted; and what a slice costs, counted on the server's log. Every id and row is invented; needs a
// server.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaits } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import type { IdentityStepAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { DICTIONARY_BLOB_MAX_BYTES, DICTIONARY_PIECES_MAX } from '../schema/masking-registry.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { instant } from './administration.ts';
import { publishGeneration } from './identityGenerations.ts';
import { StepTooLarge, claimIdentityStep, nextStepDue, readStepInputs, releaseStep, writeSlice, type StepClaim } from './identitySteps.ts';
import { askedStep, batchAdded } from './stepAsks.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { askStep } from './testing/stepAsk.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const AT = Date.UTC(2026, 10, 16, 12);
const LEASE = 60_000;
let projects = 0;

/** A project of its own, with its erasure mark. */
async function project(): Promise<string> {
    const n = ++projects;
    await searchWorld(s).project(`prj-steps-${n}`, `owner-steps-${n}`);
    return `prj-steps-${n}`;
}

/** The queue emptied: each lesson claims from its own projects' asks alone. */
const emptied = () => s.sql`DELETE FROM core.identity_steps`;

const ask = (projectId: string, at = AT) => askStep(s.db, projectId, at);
const claim = async (at: number): Promise<StepClaim | null> => claimIdentityStep(s.db, at, LEASE);
const SEALED = Buffer.alloc(93, 7).toString('base64url');
const row = (n: number) => ({ key: n.toString(16).padStart(64, '0'), sealed: SEALED });
const COUNTS = { pages: 0, nodes: 0, candidates: 0, proposed: 0, pairs: 0, closure: 0, rounds: 1, passes: 0, cached: 0, modelMs: 0, pagesUnread: 0 };
const answer = (over: Partial<IdentityStepAnswer> = {}): IdentityStepAnswer => ({
    fingerprint: 'f'.repeat(64), keys: [row(1)], judgments: [row(2)], proposals: [row(3)], stale: { keys: [], judgments: [], proposals: [] },
    publication: { links: [], state: SEALED, names: [] }, counts: COUNTS, ...over,
});
const resumed = (over: Partial<IdentityStepAnswer> = {}) => answer({ publication: null, ...over });

/** The fingerprint of a source of no passage (core.source_fingerprint), which the commit of a first stage holds its row to. */
const EMPTY_SOURCE = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

/** A document present in a project, its first stage committed at `version`, as the inputs' fingerprint reads it; a Space of the project's for it. */
async function documentOf(projectId: string, n: number, version = 1): Promise<string> {
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'space-steps', 'A Space') ON CONFLICT DO NOTHING`;
    const id = `doc_${n.toString(16).padStart(32, '0')}`;
    await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
        source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source) VALUES (${projectId}, 'space-steps', ${id}, 'subject', 'owner-steps',
        ${`mem_${n.toString(16).padStart(32, '0')}`}, ${version}, ${version}, 1, ${EMPTY_SOURCE}, ${s.sql.array([version, 1, 0])}::pg_catalog.int8[], now(), 1, 'person', 'document')`;
    return id;
}

/** The project's row of the queue, and the rows of its archives. */
async function stateOf(projectId: string) {
    const [step] = await s.sql<Array<{ requested: number; served: number; attempts: number; last_failure: string | null; leased: boolean; available: number }>>`
        SELECT requested::int, served::int, attempts, last_failure, lease_id IS NOT NULL AS leased, (extract(epoch FROM available_at) * 1000)::float8 AS available
        FROM core.identity_steps WHERE project_id = ${projectId}`;
    const [rows] = await s.sql<Array<{ judgments: number; proposals: number; keys: number; generations: number }>>`SELECT
        (SELECT count(*)::int FROM core.identity_judgments WHERE project_id = ${projectId}) AS judgments,
        (SELECT count(*)::int FROM core.identity_proposals WHERE project_id = ${projectId}) AS proposals,
        (SELECT count(*)::int FROM core.identity_keys WHERE project_id = ${projectId}) AS keys,
        (SELECT count(*)::int FROM core.identity_generations WHERE project_id = ${projectId}) AS generations`;
    return { step, rows: rows! };
}

test('an ask is counted on the project\'s one row; a publication serves every ask its claim saw, and an ask after it is due again', async () => {
    await emptied();
    const p = await project();
    await ask(p);
    await ask(p);
    assert.deepEqual([(await stateOf(p)).step?.requested, (await stateOf(p)).step?.served], [2, 0]);
    const taken = await claim(AT + 1_000);
    assert.equal(taken?.requested, 2);
    assert.equal((await writeSlice(s.db, taken!, await readStepInputs(s.db, p), answer(), AT + 2_000)).outcome, 'published');
    assert.deepEqual([(await stateOf(p)).step?.served, await claim(AT + 3_000)], [2, null], 'served, nothing due');
    await ask(p, AT + 4_000);
    assert.equal((await claim(AT + 5_000))?.projectId, p, 'asked again, due again');
});

// @lesson -- red with a deletion's ask not kept as one, whether it makes the project's row or moves it, by the CTE a Space's deletion writes or the one a
// deletion's last statement takes its project's rows by (stepAsks.ts, batchAdded): the generations from before it stayed; and red with another's ask taken
// for one: they went with no deletion.
test('a deletion\'s ask is kept as the last a deletion made, in either form, the project\'s first or not; another\'s leaves it as it was', async () => {
    await emptied();
    const kept = async (projectId: string) => (await s.sql<Array<{ requested: number; deletion: number | null }>>`SELECT requested::int, deletion_ask::int AS deletion
        FROM core.identity_steps WHERE project_id = ${projectId}`).map((r) => [r.requested, r.deletion])[0];
    const statement = async (projectId: string, deletion: boolean) => { await s.db.execute(sql`WITH ${askedStep(projectId, AT, { deletion }).cte} SELECT 1 AS asked`); };
    // A deletion's last statement asks a deletion's step alone: another's ask is a statement's.
    const last = async (projectId: string) => {
        await s.db.execute(sql`WITH ${batchAdded(projectId, instant(AT), sql`SELECT NULL::pg_catalog.text WHERE false`, { deletion: true, counted: sql`false`, after: [] }).cte} SELECT 1 AS asked`);
    };
    for (const deleting of [(projectId: string) => statement(projectId, true), last]) {
        const [first, moved] = [await project(), await project()];
        await deleting(first);
        assert.deepEqual(await kept(first), [1, 1]);
        await statement(moved, false);
        assert.deepEqual(await kept(moved), [1, null]);
        await deleting(moved);
        await statement(moved, false);
        assert.deepEqual(await kept(moved), [3, 2]);
        await deleting(moved);
        assert.deepEqual(await kept(moved), [4, 4]);
    }
});

test('the oldest availability is taken first, under a lease no other claim takes until it passes', async () => {
    await emptied();
    const [p1, p2] = [await project(), await project()];
    await ask(p1, AT);
    await ask(p2, AT + 1);
    const first = await claim(AT + 10);
    const second = await claim(AT + 10);
    assert.deepEqual([first?.projectId, second?.projectId, await claim(AT + 10)], [p1, p2, null]);
    const again = await claim(AT + 10 + LEASE);
    assert.equal(again?.projectId, p1, 'its lease passed');
    assert.notEqual(again?.lease, first?.lease);
    assert.equal((await writeSlice(s.db, first!, await readStepInputs(s.db, p1), answer(), AT + 20 + LEASE)).outcome, 'fenced', 'its lease taken over');
});

test('two projects\' steps are served in turn: each slice put back behind the other, none starving it', async () => {
    await emptied();
    const [p1, p2] = [await project(), await project()];
    await ask(p1, AT);
    await ask(p2, AT + 1);
    const served: string[] = [];
    for (let k = 0; k < 6; k++) {
        const at = AT + 100 * (k + 1);
        const taken = await claim(at);
        served.push(taken!.projectId);
        assert.equal((await writeSlice(s.db, taken!, await readStepInputs(s.db, taken!.projectId), resumed(), at)).outcome, 'resumed');
    }
    assert.deepEqual(served, [p1, p2, p1, p2, p1, p2]);
});

test('a slice\'s write is fenced where the erasure mark moved since its inputs were read: nothing kept or published, the step put back at once', async () => {
    await emptied();
    const p = await project();
    await ask(p);
    const taken = await claim(AT + 1_000);
    const read = await readStepInputs(s.db, p);
    await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${p}`;
    assert.equal((await writeSlice(s.db, taken!, read, answer(), AT + 2_000)).outcome, 'fenced');
    const after = await stateOf(p);
    assert.deepEqual([after.rows, after.step?.leased, after.step?.available, after.step?.served], [{ judgments: 0, proposals: 0, keys: 0, generations: 0 }, false, AT + 2_000, 0],
        'nothing kept, the step put back to be computed again at once');
    assert.equal((await writeSlice(s.db, taken!, read, resumed(), AT + 3_000)).outcome, 'fenced', 'its lease let go: nothing written by it again');
    assert.equal((await claim(AT + 2_000))?.projectId, p);
});

/** Resolves once a backend of the scratch database waits for a lock: the slice's write, behind the one another connection holds. */
async function waitingOnALock(): Promise<void> {
    for (let k = 0; k < 250; k += 1) {
        if (await heldWaits(s.sql, s.name) > 0) return;
        await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail('the control: the slice\'s write never waited for the lock another connection holds');
}

for (const [kind, written] of [['done', answer()], ['past its budget', resumed()]] as const) {
    test(`a lease taken over while its slice, ${kind}, waits for a lock is lost once the slice holds it: nothing kept or published`, async () => {
        await emptied();
        const p = await project();
        await ask(p);
        const old = (await claimIdentityStep(s.db, AT, 1_000))!;
        const read = await readStepInputs(s.db, p);
        let release = () => {};
        let holding = () => {};
        const gate = new Promise<void>((r) => { release = r; });
        const held = new Promise<void>((r) => { holding = r; });
        // Done, the write waits for the lock of identities; past its budget, for the erasure mark, which another connection holds.
        const blocker = s.sql.begin(async (q) => {
            if (kind === 'done') await q`SELECT pg_advisory_xact_lock(hashtextextended(json_build_array('identity', ${p}::text)::text, 0))`;
            else await q`SELECT 1 FROM core.erasure_marks WHERE project_id = ${p} FOR UPDATE`;
            holding();
            await gate;
        });
        await held;
        const writing = writeSlice(s.db, old, read, written, AT + 2_000);
        await waitingOnALock();
        assert.equal((await claim(AT + 2_000))?.projectId, p, 'the control: its lease passed, and another runner took it');
        release();
        await blocker;
        assert.equal((await writing).outcome, 'fenced');
        const after = await stateOf(p);
        assert.deepEqual([after.rows, after.step?.leased], [{ judgments: 0, proposals: 0, keys: 0, generations: 0 }, true], 'nothing kept, the other lease held');
    });
}

test('a slice past its budget keeps its rows, each key once, and is put back with its ask unserved; the next publishes and deletes the stale', async () => {
    await emptied();
    const p = await project();
    await ask(p);
    const taken = await claim(AT + 1_000);
    const read = await readStepInputs(s.db, p);
    assert.equal((await writeSlice(s.db, taken!, read, resumed(), AT + 2_000)).outcome, 'resumed');
    const after = await stateOf(p);
    assert.deepEqual([after.rows, after.step?.requested, after.step?.served, after.step?.leased, after.step?.available],
        [{ judgments: 1, proposals: 1, keys: 1, generations: 0 }, 1, 0, false, AT + 2_000]);
    const next = await claim(AT + 3_000);
    const written = await writeSlice(s.db, next!, await readStepInputs(s.db, p), answer({ keys: [row(1), row(4)], stale: { keys: [row(1).key], judgments: [], proposals: [] } }), AT + 4_000);
    assert.deepEqual(written, { outcome: 'published', generation: 1, current: true });
    const [published] = await s.sql<Array<{ inputs: string; runtime: string; state: number }>>`SELECT inputs_fingerprint AS inputs, runtime, octet_length(state)::int AS state
        FROM core.identity_generations WHERE project_id = ${p}`;
    assert.deepEqual(published, { inputs: read.fingerprint, runtime: 'f'.repeat(64), state: 93 });
    assert.deepEqual((await s.sql`SELECT key FROM core.identity_keys WHERE project_id = ${p}`).map((r) => r.key), [row(4).key], 'the stale row deleted, the new kept');
    assert.equal((await stateOf(p)).step?.served, 1);
});

/** The upkeep's asks as `kind:target`: every project's, the table naming none, which a lesson empties first. */
const upkeepAsked = async (): Promise<string[]> => (await s.sql<Array<{ at: string }>>`SELECT kind || ':' || target AS at FROM core.upkeep_asks ORDER BY 1`).map((r) => r.at);

/** A project whose step kept a row in each archive -- keys row(1), judgments row(2), proposals row(3) -- and is due again for its publication. */
async function keptOneOfEach(): Promise<{ readonly project: string; readonly next: StepClaim }> {
    await emptied();
    const p = await project();
    await ask(p);
    assert.equal((await writeSlice(s.db, (await claim(AT + 1_000))!, await readStepInputs(s.db, p), resumed(), AT + 2_000)).outcome, 'resumed');
    return { project: p, next: (await claim(AT + 3_000))! };
}

// Each archive in turn the one a publication takes its stale rows out of, a row kept in each: the upkeep asked of that archive alone;
// a publication naming stale rows no archive holds, none taken out: nothing asked. @lesson -- red with every archive asked where any
// lost a row (identitySteps.ts, `touched`): a version's change that takes a project's keys out vacuums the judgments and the proposals
// every project shares as well.
test('a publication asks the upkeep of each archive it took rows out of and of no other; one that took none out asks nothing', async () => {
    const none = { judgments: [], proposals: [], keys: [] };
    for (const [list, key] of [['keys', row(1).key], ['judgments', row(2).key], ['proposals', row(3).key]] as const) {
        const { project: p, next } = await keptOneOfEach();
        await s.sql`DELETE FROM core.upkeep_asks`;
        const written = await writeSlice(s.db, next, await readStepInputs(s.db, p), answer({ ...none, stale: { ...none, [list]: [key] } }), AT + 4_000);
        assert.deepEqual(written, { outcome: 'published', generation: 1, current: true });
        assert.deepEqual((await stateOf(p)).rows, { judgments: 1, proposals: 1, keys: 1, generations: 1, [list]: 0 }, `the control: its ${list}' row taken out`);
        assert.deepEqual(await upkeepAsked(), [`root:identity_${list}`], `its ${list}' upkeep asked alone`);
    }
    const { project: p, next } = await keptOneOfEach();
    await s.sql`DELETE FROM core.upkeep_asks`;
    const unheld = { judgments: [row(7).key], proposals: [row(8).key], keys: [row(9).key] };
    assert.equal((await writeSlice(s.db, next, await readStepInputs(s.db, p), answer({ ...none, stale: unheld }), AT + 4_000)).outcome, 'published');
    assert.deepEqual([(await stateOf(p)).rows, await upkeepAsked()], [{ judgments: 1, proposals: 1, keys: 1, generations: 1 }, []], 'none taken out, nothing asked');
});

test('a publication whose inputs moved under it publishes nothing and is put back: an administrator\'s input written after its read', async () => {
    await emptied();
    const p = await project();
    const [a, b] = ['a1'.repeat(8), 'b2'.repeat(8)];
    for (const id of [a, b]) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${p}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
    await ask(p);
    const taken = await claim(AT + 1_000);
    const read = await readStepInputs(s.db, p);
    await s.sql`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version, unmerge)
        VALUES (${p}, ${a}, ${b}, 'admin-steps', now(), 1, false)`;
    assert.deepEqual(await writeSlice(s.db, taken!, read, answer(), AT + 2_000), { outcome: 'moved' });
    const after = await stateOf(p);
    assert.deepEqual([after.rows.generations, after.rows.judgments, after.step?.served, after.step?.leased], [0, 1, 0, false], 'its rows kept, its ask unserved');
    const again = await readStepInputs(s.db, p);
    assert.notEqual(again.fingerprint, read.fingerprint);
    assert.equal((await writeSlice(s.db, (await claim(AT + 3_000))!, again, answer(), AT + 4_000)).outcome, 'published', 'computed again from the inputs that stand');
});

test('@lesson a publication whose generation another took since its read publishes nothing and is put back, its inputs the same: an operation that wrote none', async () => {
    // @lesson -- red with the slice published under the next number: its keys, computed for the generation it read, are none of the one
    // it publishes, and every partial name would reach nothing until the next step.
    await emptied();
    const p = await project();
    await ask(p);
    const taken = await claim(AT + 1_000);
    const read = await readStepInputs(s.db, p);
    await s.db.transaction((tx) => publishGeneration(tx, p, []));
    assert.deepEqual(await writeSlice(s.db, taken!, read, answer(), AT + 2_000), { outcome: 'moved' });
    const again = await readStepInputs(s.db, p);
    assert.deepEqual([again.fingerprint, again.request.generation], [read.fingerprint, read.request.generation + 1], 'the same inputs, the next generation');
    assert.equal((await writeSlice(s.db, (await claim(AT + 3_000))!, again, answer(), AT + 4_000)).outcome, 'published');
});

test('a publication behind documents added since its read publishes the classes of those it read and leaves the step due; one also moved otherwise is put back', async () => {
    await emptied();
    const p = await project();
    const first = await documentOf(p, 1);
    await ask(p);
    let taken = await claim(AT + 1_000);
    let read = await readStepInputs(s.db, p);
    await documentOf(p, 2);
    await ask(p);
    assert.deepEqual(await writeSlice(s.db, taken!, read, answer(), AT + 2_000), { outcome: 'published', generation: 1, current: false });
    const [published] = await s.sql<Array<{ inputs: string }>>`SELECT inputs_fingerprint AS inputs FROM core.identity_generations WHERE project_id = ${p}`;
    assert.equal(published?.inputs, read.fingerprint, 'the generation names the inputs it was computed from');
    assert.deepEqual([(await stateOf(p)).step?.requested, (await stateOf(p)).step?.served], [2, 0], 'every ask left due, the next step\'s to serve');
    const [a, b] = ['a3'.repeat(8), 'b4'.repeat(8)];
    const moves = {
        'a new version': () => s.sql`UPDATE core.documents SET received_version = 2, version = 2, erasure_mark = ${s.sql.array([2, 1, 0])}::pg_catalog.int8[] WHERE document_id = ${first}`,
        'an administrator\'s input': async () => {
            for (const id of [a, b]) await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${p}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
            await s.sql`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version, unmerge) VALUES (${p}, ${a}, ${b}, 'admin-steps', now(), 1, false)`;
        },
        'a document gone': () => s.sql`DELETE FROM core.documents WHERE project_id = ${p} AND document_id = ${first}`,
    };
    for (const [k, [why, move]] of Object.entries(moves).entries()) {
        taken = await claim(AT + 3_000 + k * 1_000);
        read = await readStepInputs(s.db, p);
        await documentOf(p, 10 + k);
        await move();
        assert.deepEqual(await writeSlice(s.db, taken!, read, answer(), AT + 3_500 + k * 1_000), { outcome: 'moved' }, `a document added and ${why}`);
    }
});

test('a step resumed reads again the documents its first slice read: one received since is the next step\'s, the slice that ends publishing behind it; its reading moved, every document present', async () => {
    // @lesson -- a slice that reads every document present takes a flow's newest with each slice: past one slice's work, the step publishes
    // nothing while the flow lasts.
    await emptied();
    const p = await project();
    const first = await documentOf(p, 1);
    await ask(p);
    let taken = await claim(AT + 1_000);
    const read = await readStepInputs(s.db, p, taken!.reading);
    assert.equal((await writeSlice(s.db, taken!, read, resumed(), AT + 1_500)).outcome, 'resumed');
    await documentOf(p, 2);
    await ask(p);
    taken = await claim(AT + 2_000);
    const next = await readStepInputs(s.db, p, taken!.reading);
    assert.deepEqual(next.request.documents.map((d) => d.id), [first], 'the next slice reads the first slice\'s documents alone');
    assert.deepEqual([next.fingerprint, taken!.reading], [read.fingerprint, read.reading], 'its inputs those it began from, its reading kept on the step');
    assert.deepEqual(await writeSlice(s.db, taken!, next, answer(), AT + 2_500), { outcome: 'published', generation: 1, current: false });
    assert.deepEqual([(await stateOf(p)).step?.requested, (await stateOf(p)).step?.served], [2, 0], 'every ask left due');
    taken = await claim(AT + 3_000);
    const both = await readStepInputs(s.db, p, taken!.reading);
    assert.deepEqual([taken!.reading, both.request.documents.length], [null, 2], 'the next step\'s reading let go: every document present');
    assert.equal((await writeSlice(s.db, taken!, both, resumed(), AT + 3_500)).outcome, 'resumed');
    // A document of the reading received again since, a new one beside it: the reading moved, every document present read.
    await documentOf(p, 3);
    await ask(p);
    await s.sql`UPDATE core.documents SET received_version = 2, version = 2, received_ticket = pg_catalog.nextval('core.receipt_tickets'),
        erasure_mark = ${s.sql.array([2, 1, 0])}::pg_catalog.int8[] WHERE document_id = ${first}`;
    taken = await claim(AT + 4_000);
    const moved = await readStepInputs(s.db, p, taken!.reading);
    assert.deepEqual(moved.request.documents.map((d) => `${d.id}@${d.version}`), [`${first}@2`, `doc_${'0'.repeat(31)}2@1`, `doc_${'0'.repeat(31)}3@1`]);
    assert.deepEqual(await writeSlice(s.db, taken!, moved, answer(), AT + 4_500), { outcome: 'published', generation: 2, current: true });
    assert.deepEqual([(await stateOf(p)).step?.served, await claim(AT + 5_000)], [3, null], 'current: every ask served');
});

test('a failure lets the step go with its code, paused and counted; the next slice that is not one clears them', async () => {
    await emptied();
    const p = await project();
    await ask(p);
    await releaseStep(s.db, (await claim(AT + 1_000))!, 'masker_unavailable', AT + 1_000, 5_000);
    const failed = await stateOf(p);
    assert.deepEqual([failed.step?.attempts, failed.step?.last_failure, failed.step?.leased, await nextStepDue(s.db, () => AT)], [1, 'masker_unavailable', false, AT + 6_000]);
    assert.equal(await claim(AT + 5_999), null, 'paused');
    const taken = await claim(AT + 6_000);
    assert.equal(taken?.attempts, 1);
    await writeSlice(s.db, taken!, await readStepInputs(s.db, p), resumed(), AT + 7_000);
    assert.deepEqual([(await stateOf(p)).step?.attempts, (await stateOf(p)).step?.last_failure], [0, null]);
});

test('a sealed row and a generation\'s state hold the lengths the masker pads to, a power of two from 64 bytes to 64 KiB, past it a multiple of it, and no other', async () => {
    const p = await project();
    // The masker's content padded, with its version, nonce and tag (services/masker/src/identity/archives.ts, paddedBytes), and lengths it never writes.
    const written = [64, 128, 256, 512, 1_024, 2_048, 4_096, 8_192, 16_384, 32_768, 65_536, 131_072, 196_608].map((n) => n + 29);
    const never = [32, 96, 160, 192, 384, 65_536 + 64, 100_000].map((n) => n + 29);
    let key = 0;
    const kept = (table: string, bytes: number) => s.sql`INSERT INTO ${s.sql(`core.${table}`)} (project_id, key, sealed)
        VALUES (${p}, ${(++key).toString(16).padStart(64, '0')}, ${Buffer.alloc(bytes, 9)})`;
    const state = (generation: number, bytes: number) => s.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark, state)
        VALUES (${p}, ${generation}, now(), 0, ${Buffer.alloc(bytes, 9)})`;
    let generation = 0;
    for (const bytes of written) {
        for (const table of ['identity_judgments', 'identity_proposals', 'identity_keys']) await kept(table, bytes);
        await state(++generation, bytes);
    }
    for (const bytes of never) {
        for (const table of ['identity_judgments', 'identity_proposals', 'identity_keys']) await assert.rejects(kept(table, bytes), /_sealed_chk/, `${table}, ${bytes} bytes`);
        await assert.rejects(state(++generation, bytes), /identity_generations_state_chk/, `a state of ${bytes} bytes`);
    }
});

/** A write of the project's, its dictionary's pieces of these lengths, its epoch 0: what a page's or a brief's masking leaves. */
async function writeOf(projectId: string, ns: string, lengths: readonly number[]): Promise<void> {
    const family = ns.padEnd(32, '0');
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
        VALUES (${projectId}, ${ns}, 'family', 'space-steps', ${family}, '{"suite":true}')`;
    for (const [at, bytes] of lengths.entries()) {
        const blob = Buffer.alloc(bytes, 0xab);
        blob[0] = 1;
        blob.writeUInt32BE(0, 1);
        await s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
            VALUES (${projectId}, ${ns}, ${at + 1}, ${lengths.length}, 'space-steps', ${family}, ${blob})`;
    }
}

test('a read counts what its request holds and nothing it never reads, a dictionary no passage names; past its bound, it is let go as too large', async () => {
    await emptied();
    const p = await project();
    const doc = await documentOf(p, 40);
    // A page's write of two pieces, the first full at the cap, as the masker cuts a dictionary.
    await writeOf(p, 'aaaaaaaaaaaaaaaa', [DICTIONARY_BLOB_MAX_BYTES, 1_200]);
    // A brief's write, which no passage names, its dictionary at its most: the read never holds it.
    await writeOf(p, 'bbbbbbbbbbbbbbbb', Array<number>(DICTIONARY_PIECES_MAX).fill(DICTIONARY_BLOB_MAX_BYTES));
    // The passages as a stage writes them, in its document's transition (core.written_in_a_transition), which the suite forges.
    await s.sql.begin(async (q) => {
        await q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${p}/${doc}`}, true)`;
        await q`INSERT INTO core.passages ${q(Array.from({ length: 20 }, (_, k) => ({ project_id: p, space_key: spaceKeyOf(p, 'space-steps'), document_id: doc, version: 1,
            ordinal: k + 1, page: 1, is_table: false, text: `TEST passage ${k + 1} `.padEnd(200, 'x'), tier3_ns: 'aaaaaaaaaaaaaaaa' })))}`;
    });
    for (let n = 1; n <= 10; n++) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${n.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, n)})`;
    const read = await readStepInputs(s.db, p);
    const bytes = Buffer.byteLength(JSON.stringify(read.request), 'utf8');
    assert.deepEqual([read.request.writes.map((w) => w.namespace), read.request.passages.length, read.request.judgments.length], [['aaaaaaaaaaaaaaaa'], 20, 10]);
    await assert.doesNotReject(readStepInputs(s.db, p, null, bytes), 'read at the bound of what it holds, the dictionary it never reads not counted');
    await assert.rejects(readStepInputs(s.db, p, null, Math.floor(bytes * 0.95)), StepTooLarge, 'within a twentieth of what it holds, counted');
});

test('what a slice costs, warm, on the server\'s log and on the relay: its read 10 statements and 17 round trips, its write past its budget 6 and 10, done 11 and 20, each in its one transaction', async (t: TestContext) => {
    await emptied();
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    const relay = await heldRelay(log.url, {});
    const product = connectDatabase(relay.url, { max: 1 });
    try {
        const p = await project();
        const counted: Record<string, { readonly statements: number; readonly roundTrips: number }> = {};
        for (const [k, [name, a]] of ([['warming', resumed()], ['past its budget', resumed()], ['done', answer()]] as const).entries()) {
            const at = AT + 10_000 * (k + 1);
            await ask(p, at);
            const taken = await claimIdentityStep(product.db, at, LEASE);
            const reading = relay.counts();
            log.clear();
            const read = await readStepInputs(product.db, p);
            counted[`${name}, its read`] = { statements: log.statements().length, roundTrips: relay.counts().roundTrips - reading.roundTrips };
            const before = relay.counts();
            log.clear();
            await writeSlice(product.db, taken!, read, a, at);
            counted[name] = { statements: log.statements().length, roundTrips: relay.counts().roundTrips - before.roundTrips };
        }
        t.diagnostic(JSON.stringify(counted));
        // BEGIN, the mark held, the lease read again and locked, the rows kept, the step put back, COMMIT; done: the mark and the lock, the
        // lease, the documents present and the inputs read again, the stale rows deleted, the generation in two, then the step put back.
        // BEGIN and COMMIT a round trip each, every other statement, with its parameters, two.
        assert.deepEqual([counted['past its budget'], counted.done], [{ statements: 6, roundTrips: 10 }, { statements: 11, roundTrips: 20 }]);
        // The read: BEGIN, its snapshot's mode, the documents present, what it would hold in two, their passages, the material, the archives'
        // rows, the inputs, COMMIT.
        assert.deepEqual([counted['done, its read']!.statements, counted['done, its read']!.roundTrips], [10, 17]);
    } finally {
        await product.close();
        await relay.close();
        await log.close();
    }
});

// @lesson -- red with a step reading the passages of a version a change of the masking profile withheld (identitySteps.ts, readStepInputs's
// `readable`): text masked under a profile weaker than the project's handed to the judge, which no reader reads.
test('@lesson a step reads no passage of a version a change of the masking profile withheld, as no reader does', async () => {
    const p = await project();
    const [kept, withheld] = [await documentOf(p, 50), await documentOf(p, 51)];
    await writeOf(p, 'cccccccccccccccc', [64]);
    for (const doc of [kept, withheld]) {
        await s.sql.begin(async (q) => {
            await q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${p}/${doc}`}, true)`;
            await q`INSERT INTO core.passages ${q({ project_id: p, space_key: spaceKeyOf(p, 'space-steps'), document_id: doc, version: 1, ordinal: 1, page: 1,
                is_table: false, text: `TEST a page of ${doc}.`, tier3_ns: 'cccccccccccccccc' })}`;
        });
    }
    const documents = async () => [...new Set((await readStepInputs(s.db, p)).request.passages.map((passage) => passage.document))].sort();
    assert.deepEqual(await documents(), [kept, withheld].sort(), 'the control');
    await s.sql`UPDATE core.documents SET withheld_at = now() WHERE project_id = ${p} AND document_id = ${withheld}`;
    assert.deepEqual(await documents(), [kept]);
});
