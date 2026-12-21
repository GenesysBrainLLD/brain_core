// @lesson: a member's removal holds from its commit: the next read refuses them; a write of theirs at its commit's gate commits before it,
// the removal waiting for the membership it holds, or is refused not_a_member; and their pages in the queue end at their version's first
// stage, as a writer refused does. The stages are the real ones, on a client whose COMMIT a relay holds (testing/stageWorld.ts), the
// removal the statement its route runs (people.ts, removeMember), held open in a transaction of the suite's where an order asks it: seen in
// pg_locks, never timed. And what a removal writes, for each caller, asked again, and beside an add. Needs a server, as the other suites here.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { decideSpaceWrite } from '../../../../packages/kernel-authorization/src/index.ts';
import { decideSpaces } from '../http/readGate.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import type { SessionProof, SessionUse } from '../session/ports.ts';
import { SESSION_KEY, boundClient } from '../session/testing/boundClient.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { addAdministrator, addMember, removeMember, type MemberRemoved } from './people.ts';
import { readSearchFactsUnderSession } from './spaceReadFacts.ts';
import { readSealedIngestFacts } from './sealedIngestFacts.ts';
import { readSpaceWriteFacts } from './spaceWriteFacts.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { AT, WAITS, claimed, embedder, firstPorts, lockWaits, receive, relayed, stageJob, stageWorld, type Received, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const REMOVED_AT = AT.getTime() + 2_000;

/** A session of `subject` and `use`, and the proof of its key a second after AT. */
async function session(subject: string, use: SessionUse = 'admin'): Promise<SessionProof> {
    const tokenHash = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    await new PostgresSessionStore(s.db).forSubject(subject, 'mint', (tx) => tx.insert({ use, key: SESSION_KEY, tokenHash, createdAt: AT, expiresAt: new Date(AT.getTime() + 600_000) }));
    return { tokenHash, at: AT.getTime() + 1_000, thumbprint: SESSION_KEY.thumbprint };
}

/** The memberships of a project, each with its version, and its audit lines: what a removal writes, and all it could. */
async function written(projectId: string) {
    const [row] = await s.sql`SELECT
        (SELECT json_agg(json_build_array(cluster_id, subject, added_by, deleted_at, deleted_by, xmin::text) ORDER BY cluster_id, subject) FROM core.cluster_members WHERE project_id = ${projectId}) AS members,
        (SELECT json_agg(json_build_array(actor_kind, actor_id, action, target_collection, target_doc_path) ORDER BY occurred_at) FROM core.audit_logs WHERE project_id = ${projectId}) AS audit`;
    return row as { members: unknown[][]; audit: string[][] | null };
}

const memberRow = async (w: StageWorld, subject: string) => (await s.sql<Array<{ added_by: string; deleted_at: Date | null; deleted_by: string | null }>>`
    SELECT added_by, deleted_at, deleted_by FROM core.cluster_members WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} AND subject = ${subject}`)[0];

/** The world's writer removed from its Space by its owner, on `db`'s connection. */
const removeWriter = (w: StageWorld, proof: SessionProof): Promise<MemberRemoved> => removeMember(s.db, proof, w.projectId, w.clusterId, w.writer, REMOVED_AT);

/** The same, held open in a transaction of the suite's after its statement, until released. */
async function removalHeld(t: TestContext, w: StageWorld, proof: SessionProof): Promise<{ readonly release: () => void; readonly done: Promise<MemberRemoved> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.after(() => release());
    let there!: () => void;
    const written = new Promise<void>((resolve) => { there = resolve; });
    const done = s.db.transaction(async (tx) => {
        const removed = await removeMember(tx, proof, w.projectId, w.clusterId, w.writer, REMOVED_AT);
        there();
        await released;
        return removed;
    });
    done.catch(() => {});
    await Promise.race([written, done]);
    return { release, done };
}

const jobOf = async (jobId: string) => (await s.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0];
const passages = async (written: Received) => (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId}`).map((p) => p.text);
const MINUTES = 'TEST The minutes of the meeting, as they were sent.';

// ------------------------------------------------------------------------------------------------- what a removal writes

test('a member removed by the owner, and by an administrator: the tombstone with who and when, its audit line; asked again, and of a person who is no member, nothing removed or written; another member and another Space untouched', async () => {
    for (const by of ['owner', 'administrator'] as const) {
        const w = await stageWorld(s);
        const remover = by === 'owner' ? w.owner : `admin-${w.projectId}`;
        if (by === 'administrator') {
            await s.sql`INSERT INTO core.users (subject) VALUES (${remover})`;
            await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${w.projectId}, ${remover}, ${w.owner})`;
        }
        await searchWorld(s).space(w.projectId, 'other');
        await searchWorld(s).member(w.projectId, 'other', w.writer);
        await s.sql`UPDATE core.cluster_members SET added_at = ${AT} WHERE project_id = ${w.projectId}`;
        const before = await written(w.projectId);
        assert.deepEqual(((r) => [r.space, r.removed])(await removeWriter(w, await session(remover))), [true, true]);
        assert.deepEqual({ ...await memberRow(w, w.writer) }, { added_by: w.owner, deleted_at: new Date(REMOVED_AT), deleted_by: remover });
        const once = await written(w.projectId);
        assert.deepEqual(once.audit, [['subject', remover, 'member_removed', 'cluster_members', `cluster_members:${w.clusterId}:${w.writer}`]]);
        const others = (rows: unknown[][]) => rows.filter(([space, subject]) => !(space === w.clusterId && subject === w.writer));
        assert.deepEqual(others(once.members), others(before.members), 'no other membership written');
        for (const subject of [w.writer, 'never-a-member']) {
            assert.deepEqual(((r) => [r.space, r.removed])(await removeMember(s.db, await session(w.owner), w.projectId, w.clusterId, subject, REMOVED_AT + 1_000)), [true, false]);
        }
        assert.deepEqual(await written(w.projectId), once);
    }
    // A membership given by a clock ahead of the remover's: ended at its own instant.
    const w = await stageWorld(s);
    await s.sql`UPDATE core.cluster_members SET added_at = ${new Date(REMOVED_AT + 60_000)} WHERE project_id = ${w.projectId}`;
    await removeWriter(w, await session(w.owner));
    assert.deepEqual((await memberRow(w, w.writer))?.deleted_at, new Date(REMOVED_AT + 60_000));
});

test('each caller that may not remove: a data session of the owner\'s, the member themself, another member, a stranger, another key\'s proof, a session revoked; and a Space that is not there, tombstoned or another project\'s: nothing written', async () => {
    const w = await stageWorld(s);
    const other = await stageWorld(s);
    await s.sql`INSERT INTO core.users (subject) VALUES (${`stranger-${w.projectId}`})`;
    await searchWorld(s).space(w.projectId, 'gone');
    await searchWorld(s).member(w.projectId, 'gone', w.writer);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = 'gone'`;
    // The writer is a member of the other project too: of a Space of its own, and of one of the same id.
    await searchWorld(s).space(other.projectId, 'theirs');
    for (const space of ['theirs', other.clusterId]) await searchWorld(s).member(other.projectId, space, w.writer);
    const revoked = await session(w.owner);
    await s.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${revoked.tokenHash}`;
    const before = [await written(w.projectId), await written(other.projectId)];
    for (const [what, proof] of [
        ['the owner\'s data session', await session(w.owner, 'data')], ['the member themself', await session(w.writer)], ['another member', await session(w.member)],
        ['a stranger', await session(`stranger-${w.projectId}`)], ['another key\'s proof', { ...await session(w.owner), thumbprint: boundClient().thumbprint }], ['a session revoked', revoked],
    ] as const) {
        assert.equal((await removeWriter(w, proof)).removed, false, what);
    }
    const owner = await session(w.owner);
    for (const [project, space] of [[w.projectId, 'never'], [w.projectId, 'gone'], [w.projectId, 'theirs'], [other.projectId, other.clusterId]] as const) {
        assert.deepEqual(((r) => [r.space, r.removed])(await removeMember(s.db, owner, project, space, w.writer, REMOVED_AT)), [false, false], `${project} ${space}`);
    }
    assert.deepEqual([await written(w.projectId), await written(other.projectId)], before);
    assert.equal((await removeWriter(w, owner)).removed, true, 'the control, in the same run');
    assert.deepEqual(await written(other.projectId), before[1], 'the membership of a Space of the same id in another project stays');
});

// ------------------------------------------------------------------------------------------------- the next read and the next write

test('from the removal\'s commit the next read and the next write refuse: not_a_member in both gates\' facts; added again, both admit', async () => {
    const w = await stageWorld(s);
    const owner = await session(w.owner);
    const theirs = await session(w.writer, 'data');
    const gates = async () => {
        const read = await readSearchFactsUnderSession(s.db, { projectId: w.projectId }, theirs);
        const write = await readSealedIngestFacts(s.db, w, { ...theirs, thumbprint: null }, 'e'.repeat(64));
        assert.ok(read.session !== null && write.session !== null);
        const reads = decideSpaces({ facts: read.facts, candidates: read.carry.view, caller: { kind: 'subject', subject: w.writer } }, [w.clusterId]);
        const writes = decideSpaceWrite(write.facts, { suppliedEpoch: 0 });
        return [reads.admitted ? 'admitted' : reads.answer.body.code, writes.allowed ? 'admitted' : writes.reason];
    };
    assert.deepEqual(await gates(), ['admitted', 'admitted'], 'the control');
    await removeWriter(w, owner);
    assert.deepEqual(await gates(), ['not_a_member', 'not_a_member']);
    await addMember(s.db, owner, w.projectId, w.clusterId, w.writer, REMOVED_AT);
    assert.deepEqual(await gates(), ['admitted', 'admitted']);
});

// ------------------------------------------------------------------------------------------------- a write at its commit

test('a write of theirs at its commit, the commit first: the removal waits for the membership the gate holds, the write commits, and the removal after it; the next write is refused', WAITS, async (t) => {
    const w = await stageWorld(s);
    const owner = await session(w.owner);
    const one = await receive(s, w, { content: MINUTES });
    const [stage] = await claimed(s, [stageJob(one, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const committing = relay.nextHeld();
    const attempt = runStageOne(firstPorts(w, db, embedder()), stage!);
    attempt.catch(() => {});
    await Promise.race([committing, attempt]);
    const removal = removeWriter(w, owner);
    removal.catch(() => {});
    await lockWaits(t, s, 1, 'the removal, at the membership the commit holds', removal);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await attempt, { kind: 'committed', written: 1 });
    assert.equal((await removal).removed, true);
    assert.deepEqual([await passages(one), (await jobOf(one.jobId))?.state], [[MINUTES], 'succeeded']);
    assert.deepEqual(decideSpaceWrite(await readSpaceWriteFacts(s.db, w, w.writer, false), { suppliedEpoch: 0 }), { allowed: false, reason: 'not_a_member' });
});

test('a write of theirs at its commit, the removal first: the commit\'s gate waits for it and the write is refused not_a_member, nothing of it written', WAITS, async (t) => {
    const w = await stageWorld(s);
    const owner = await session(w.owner);
    const one = await receive(s, w, { content: MINUTES });
    const [stage] = await claimed(s, [stageJob(one, 1)]);
    const removal = await removalHeld(t, w, owner);
    const attempt = runStageOne(firstPorts(w, s.db, embedder()), stage!);
    attempt.catch(() => {});
    await lockWaits(t, s, 1, 'the commit\'s gate, at the membership the removal holds', attempt);
    removal.release();
    assert.equal((await removal.done).removed, true);
    assert.deepEqual(await attempt, { kind: 'refused', outcome: { reason: 'not_a_member' } });
    assert.deepEqual([await passages(one), await jobOf(one.jobId)], [[], { state: 'refused', outcome: { reason: 'not_a_member' } }]);
});

test('a write at its commit while its writer is added again, added for the first time, or granted the administration: the gate that started before the add committed finds them as they were, the write is refused not_a_member and ends so; the next one is admitted', WAITS, async (t) => {
    for (const given of ['added again', 'added for the first time', 'granted the administration'] as const) {
        const w = await stageWorld(s);
        const owner = await session(w.owner);
        const one = await receive(s, w, { content: MINUTES });
        const [stage] = await claimed(s, [stageJob(one, 1)]);
        if (given === 'added again') await removeWriter(w, owner);
        else await s.sql`DELETE FROM core.cluster_members WHERE project_id = ${w.projectId} AND subject = ${w.writer}`;
        // The gate held where it starts, at the project's row, which an add's foreign keys do not wait for.
        let letGo!: () => void;
        const gate = new Promise<void>((resolve) => { letGo = resolve; });
        t.after(() => letGo());
        let taken!: () => void;
        const holds = new Promise<void>((resolve) => { taken = resolve; });
        const holding = s.sql.begin(async (tx) => {
            await tx`SELECT 1 FROM core.projects WHERE project_id = ${w.projectId} FOR NO KEY UPDATE`;
            taken();
            await gate;
        });
        await Promise.race([holds, holding]);
        const attempt = runStageOne(firstPorts(w, s.db, embedder()), stage!);
        attempt.catch(() => {});
        await lockWaits(t, s, 1, 'the commit\'s gate, at the project\'s row', attempt);
        const added = given === 'granted the administration' ? (await addAdministrator(s.db, owner, w.projectId, w.writer, REMOVED_AT + 1_000)).administrator
            : (await addMember(s.db, owner, w.projectId, w.clusterId, w.writer, REMOVED_AT + 1_000)).member;
        assert.equal(added?.subject, w.writer, given);
        letGo();
        await holding;
        const refused = { reason: 'not_a_member' };
        assert.deepEqual(await attempt, { kind: 'refused', outcome: refused }, given);
        assert.deepEqual([await passages(one), await jobOf(one.jobId)], [[], { state: 'refused', outcome: refused }], given);
        assert.equal(decideSpaceWrite(await readSpaceWriteFacts(s.db, w, w.writer, false), { suppliedEpoch: 0 }).allowed, true, `${given}: the next write`);
    }
});

test('their pages in the queue end at their version\'s first stage, refused not_a_member, as a writer refused does; another writer\'s page of the Space is written', WAITS, async () => {
    const w = await stageWorld(s);
    const queued = [await receive(s, w, { content: MINUTES }), await receive(s, w, { content: 'TEST The second minutes.' })];
    const other = await receive(s, { ...w, writer: w.member }, { content: 'TEST Another writer\'s minutes.' });
    await removeWriter(w, await session(w.owner));
    const stages = await claimed(s, [...queued, other].map((written) => stageJob(written, 1)));
    const ends = [];
    for (const stage of stages) ends.push(await runStageOne(firstPorts(w, s.db, embedder()), stage));
    const refused = { kind: 'refused', outcome: { reason: 'not_a_member' } };
    assert.deepEqual(ends, [refused, refused, { kind: 'committed', written: 1 }]);
    const ended = { state: 'refused', outcome: { reason: 'not_a_member' } };
    assert.deepEqual([await jobOf(queued[0]!.jobId), await jobOf(queued[1]!.jobId), (await jobOf(other.jobId))?.state], [ended, ended, 'succeeded']);
    assert.deepEqual([await passages(queued[0]!), await passages(queued[1]!)], [[], []]);
});

// ------------------------------------------------------------------------------------------------- an add and a removal at once, and two removals

test('an add and a removal of one member at once, the removal first: the add waits for it and adds the person again; the add first: the removal, whose snapshot holds no membership, removes nothing, and the person is a member; two removals at once: one', WAITS, async (t) => {
    const w = await stageWorld(s);
    // A session each: the writes of one session take their turns.
    const [owner, adder] = [await session(w.owner), await session(w.owner)];
    const removal = await removalHeld(t, w, owner);
    const add = addMember(s.db, adder, w.projectId, w.clusterId, w.writer, REMOVED_AT + 1_000);
    add.catch(() => {});
    await lockWaits(t, s, 1, 'the add, at the membership the removal holds', add);
    removal.release();
    assert.equal((await removal.done).removed, true);
    assert.deepEqual((await add).member, { subject: w.writer, addedBy: w.owner, addedAt: new Date(REMOVED_AT + 1_000) });
    assert.deepEqual({ ...await memberRow(w, w.writer) }, { added_by: w.owner, deleted_at: null, deleted_by: null });

    for (const there of ['never there', 'removed before'] as const) {
        const person = there === 'never there' ? `new-${w.projectId}` : w.member;
        if (there === 'removed before') await removeMember(s.db, owner, w.projectId, w.clusterId, person, REMOVED_AT);
        let letGo!: () => void;
        const gate = new Promise<void>((resolve) => { letGo = resolve; });
        t.after(() => letGo());
        let reached!: () => void;
        const written = new Promise<void>((resolve) => { reached = resolve; });
        const adding = s.db.transaction(async (tx) => {
            const added = await addMember(tx, adder, w.projectId, w.clusterId, person, REMOVED_AT + 2_000);
            reached();
            await gate;
            return added;
        });
        await Promise.race([written, adding]);
        assert.equal((await removeMember(s.db, owner, w.projectId, w.clusterId, person, REMOVED_AT + 3_000)).removed, false, there);
        letGo();
        assert.equal((await adding).member?.subject, person);
        assert.equal((await memberRow(w, person))?.deleted_at, null, there);
        assert.equal((await removeMember(s.db, owner, w.projectId, w.clusterId, person, REMOVED_AT + 3_000)).removed, true, `${there}: the control, once the add has committed`);
    }

    const both = await removalHeld(t, w, owner);
    const second = removeMember(s.db, adder, w.projectId, w.clusterId, w.writer, REMOVED_AT + 4_000);
    second.catch(() => {});
    await lockWaits(t, s, 1, 'the second removal, at the membership the first holds', second);
    both.release();
    assert.deepEqual([(await both.done).removed, (await second).removed], [true, false]);
});
