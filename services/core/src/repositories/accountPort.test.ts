// The account port's row, standings and counts against a live Postgres (accountPort.ts; deletions.ts, deleteProjectGone): one worker holds
// the port at a time, and one that lost it writes neither a cursor nor a standing; a standing reaches the live project of its id and its
// incarnation alone, and never one the operator made inactive; a project active again has its queued jobs told and their waits begun anew;
// a project gone is marked once, its line the account service's; a round of counts names every live project, and every one gone since.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the other suites in this directory.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
    claimAccountPort, GONE_AGAIN_MS, keepAccountCursor, nextAccountPortDue, readProjectCounts, readFollowsDue, readProjectStatus, readProjectsGone, releaseAccountPort, writeStandings, type FollowDue, type ProjectGone,
} from './accountPort.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { ACCOUNTS_ACTOR } from './administration.ts';
import { deleteProjectGone } from './deletions.ts';
import { claimIngestJobsCounting, deferIngestJob, INGEST_JOBS_CHANNEL } from './ingestJobs.ts';
import { DELETIONS_CHANNEL } from './stepAsks.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { AT, laterDoubles, LEASE, receive, stageJob, stageWorld, throughStages, WAITS, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const T0 = AT.getTime();
const LEASE_MS = 60_000;
const MINUTE_MS = 60_000;

const statusOf = async (projectId: string) => (await s.sql<{ status: string }[]>`SELECT status FROM core.projects WHERE project_id = ${projectId}`)[0]?.status;
const told = (w: StageWorld, standing: 'active' | 'read_only' | 'suspended', incarnation = w.incarnation) => ({ project: w.projectId, incarnation, standing });

/** The port's lease, taken anew whatever the lessons before it left. */
async function lease(): Promise<string> {
    await s.sql`DELETE FROM core.account_port`;
    return (await claimAccountPort(s.db, T0, LEASE_MS))!.leaseId;
}

/** How many times each channel was told while `work` ran: a marker of the lesson's own, sent after it, comes after all it told. */
async function toldWhile(channel: string, work: () => Promise<unknown>): Promise<number> {
    let n = 0;
    let seen!: () => void;
    const marked = new Promise<void>((resolve) => { seen = resolve; });
    const listening = await s.sql.listen(channel, (payload) => { if (payload === 'TEST marker') seen(); else n += 1; });
    try {
        await work();
        await s.sql.notify(channel, 'TEST marker');
        await marked;
        return n;
    } finally {
        await listening.unlisten();
    }
}

test('the port is one worker\'s at a time: taken where a work is due and its lease free or past its end, its cursor kept and given to the next; one that lost it keeps nothing', WAITS, async () => {
    await s.sql`DELETE FROM core.account_port`;
    assert.equal(await nextAccountPortDue(s.db), null, 'no row before the first claim');
    const claims = await Promise.all([claimAccountPort(s.db, T0, LEASE_MS), claimAccountPort(s.db, T0, LEASE_MS), claimAccountPort(s.db, T0, LEASE_MS)]);
    const [first, ...others] = claims.filter((claim) => claim !== null);
    assert.deepEqual([others.length, { ...first, leaseId: '' }], [0, { leaseId: '', cursor: '', changesDue: true, countsDue: true, countedAt: null }], 'one of three at once, both works due');
    assert.equal(await nextAccountPortDue(s.db), T0 + LEASE_MS, 'held, the lease\'s end');
    assert.equal(await keepAccountCursor(s.db, first!.leaseId, 'c-1', T0 + 1_000, LEASE_MS), true);
    assert.equal(await claimAccountPort(s.db, T0 + LEASE_MS, LEASE_MS), null, 'the lease goes on from a cursor kept');
    const second = await claimAccountPort(s.db, T0 + 1_000 + LEASE_MS, LEASE_MS);
    assert.equal(second?.cursor, 'c-1', 'past its end, another\'s');
    assert.deepEqual([await keepAccountCursor(s.db, first!.leaseId, 'c-old', T0, LEASE_MS), await releaseAccountPort(s.db, first!.leaseId, { changesDueAt: 0 })], [false, false], 'the first lost it');
    const [changesDueAt, countsDueAt] = [T0 + 5 * MINUTE_MS, T0 + 60 * MINUTE_MS];
    assert.equal(await releaseAccountPort(s.db, second!.leaseId, { changesDueAt, countsDueAt, countedAt: T0 }), true);
    assert.equal(await nextAccountPortDue(s.db), changesDueAt);
    assert.equal(await claimAccountPort(s.db, changesDueAt - 1, LEASE_MS), null, 'nothing due yet');
    const third = await claimAccountPort(s.db, changesDueAt, LEASE_MS);
    assert.deepEqual({ ...third, leaseId: '' }, { leaseId: '', cursor: 'c-1', changesDue: true, countsDue: false, countedAt: T0 });
    assert.equal(await releaseAccountPort(s.db, third!.leaseId, { changesDueAt: countsDueAt + 1 }), true);
    assert.equal(await nextAccountPortDue(s.db), countsDueAt, 'the counts\' instant and the last round\'s as they were');
});

test('a standing is written on the live project of its id and incarnation, the page\'s last word on it; never over the operator\'s inactive, nor by a worker that lost the port', WAITS, async () => {
    const [a, b, inactive, anew, gone] = [await stageWorld(s), await stageWorld(s), await stageWorld(s), await stageWorld(s), await stageWorld(s)];
    await s.sql`UPDATE core.projects SET status = 'inactive' WHERE project_id = ${inactive.projectId}`;
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${gone.projectId}`;
    const held = await lease();
    const all = async () => [await statusOf(a.projectId), await statusOf(b.projectId), await statusOf(inactive.projectId), await statusOf(anew.projectId), await statusOf(gone.projectId)];
    const page = [told(b, 'suspended'), told(a, 'suspended'), told(b, 'active'), told(inactive, 'suspended'), told(anew, 'suspended', randomUUID()), told(gone, 'suspended'),
        { project: `prj_${'0'.repeat(24)}`, incarnation: randomUUID(), standing: 'suspended' as const }];
    assert.equal(await writeStandings(s.db, randomUUID(), page), null, 'another lease');
    assert.deepEqual(await all(), ['active', 'active', 'inactive', 'active', 'active']);
    assert.deepEqual(await writeStandings(s.db, held, page), { suspended: 1, readOnly: 0, activated: 0 });
    assert.deepEqual(await all(), ['suspended', 'active', 'inactive', 'active', 'active']);
    assert.deepEqual(await writeStandings(s.db, held, page), { suspended: 0, readOnly: 0, activated: 0 }, 'the same page again');
    assert.deepEqual(await writeStandings(s.db, held, [told(a, 'active'), told(inactive, 'active')]), { suspended: 0, readOnly: 0, activated: 1 });
    assert.deepEqual(await all(), ['active', 'active', 'inactive', 'active', 'active']);
    for (const [from, to, came] of [['active', 'read_only', { suspended: 0, readOnly: 1, activated: 0 }], ['read_only', 'suspended', { suspended: 1, readOnly: 0, activated: 0 }],
        ['suspended', 'read_only', { suspended: 0, readOnly: 1, activated: 0 }], ['read_only', 'active', { suspended: 0, readOnly: 0, activated: 1 }]] as const) {
        assert.deepEqual([await statusOf(a.projectId), await writeStandings(s.db, held, [told(a, to), told(inactive, to)])], [from, came], `${from} to ${to}`);
        assert.deepEqual([await statusOf(a.projectId), await statusOf(inactive.projectId)], [to, 'inactive']);
    }
    assert.deepEqual(await writeStandings(s.db, held, []), { suspended: 0, readOnly: 0, activated: 0 }, 'an empty page, the port held');
});

// @lesson -- red with the wait's beginning kept through a suspension (accountPort.ts, writeStandings, `waits`): a job that had waited before a
// suspension longer than its horizon was ended, failed, at its first wait once the project was active again.
test('@lesson a job that waited before its project was suspended is claimed once it is active again, its workers told, and waits anew however long the suspension was', WAITS, async () => {
    // Both worlds before the write: a world empties the queue as it begins.
    const [w, other] = [await stageWorld(s), await stageWorld(s)];
    const queued = stageJob(await receive(s, w, { content: 'TEST The depot opens at nine.' }), 1);
    await s.sql`UPDATE core.ingest_jobs SET waiting_since = pg_catalog.now() - interval '30 days', deferrals = 1 WHERE job_id = ${queued}`;
    const held = await lease();
    assert.equal(await toldWhile(INGEST_JOBS_CHANNEL, async () => {
        assert.deepEqual(await writeStandings(s.db, held, [told(w, 'suspended'), told(other, 'suspended')]), { suspended: 2, readOnly: 0, activated: 0 });
    }), 0, 'a suspension wakes no one');
    assert.deepEqual((await claimIngestJobsCounting(s.db, AT, 10, LEASE)).jobs, [], 'suspended, unclaimed');
    assert.equal(await toldWhile(INGEST_JOBS_CHANNEL, () => writeStandings(s.db, held, [told(w, 'active'), told(other, 'active')])), 1, 'told once, at the commit');
    const { jobs } = await claimIngestJobsCounting(s.db, AT, 10, LEASE);
    assert.deepEqual(jobs.map((job) => job.jobId), [queued]);
    const { leaseId } = jobs[0]!;
    assert.equal(await deferIngestJob(s.db, { jobId: queued, leaseId }, { at: AT, waitMs: 1_000, horizonMs: 86_400_000, pastHorizon: { failure: 'wait_past_horizon', until: AT.toISOString() } }), 'queued');
});

test('a project told gone is marked deleted once, by its incarnation, its line the account service\'s and the deletions\' runner told; another incarnation, or a second time, changes nothing', WAITS, async () => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.projects SET status = 'suspended' WHERE project_id = ${w.projectId}`;
    const now = Date.now();
    assert.equal(await toldWhile(DELETIONS_CHANNEL, async () => assert.equal(await deleteProjectGone(s.db, w.projectId, randomUUID(), now), false)), 0);
    assert.equal(await toldWhile(DELETIONS_CHANNEL, async () => assert.equal(await deleteProjectGone(s.db, w.projectId, w.incarnation, now), true)), 1);
    assert.equal(await deleteProjectGone(s.db, w.projectId, w.incarnation, now + 1), false);
    const lines = await s.sql`SELECT actor_kind AS kind, actor_id AS id, kind AS what, project_incarnation_id AS incarnation FROM core.deletion_audits WHERE project_ref = ${w.projectId}`;
    assert.deepEqual([...lines], [{ ...ACCOUNTS_ACTOR, what: 'project', incarnation: w.incarnation }]);
    const [{ deleted }] = await s.sql<{ deleted: Date }[]>`SELECT deleted_at AS deleted FROM core.projects WHERE project_id = ${w.projectId}`;
    assert.ok(deleted instanceof Date);
    // The table's own word: the account service deletes a project and nothing else.
    await assert.rejects(s.sql`INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind) VALUES (${w.projectId}, ${w.incarnation}, 'system', 'accounts', 'space')`,
        (error: { constraint_name?: string }) => error.constraint_name === 'deletion_audits_actor_of_kind_chk');
});

test('a round of counts names every live project, the suspended too, a page after another, with its live Spaces, their documents and their masked text\'s bytes', WAITS, async () => {
    const [full, bare, suspended, gone] = [await stageWorld(s), await stageWorld(s), await stageWorld(s), await stageWorld(s)];
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${full.projectId}, 'second', 'Second'), (${full.projectId}, 'left', 'Left')`;
    const texts = { default: 'TEST The café opens at eight.', second: 'TEST The depot opens at nine.', left: 'TEST The yard is closed.' };
    for (const [clusterId, content] of Object.entries(texts)) {
        const space: StageWorld = { ...full, clusterId };
        await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${full.projectId}, ${clusterId}, ${full.writer}, ${full.owner}) ON CONFLICT DO NOTHING`;
        // Its first stage committed, its passages the version a reader sees; its second left unrun.
        await throughStages(s, space, await receive(s, space, { content }), 2, laterDoubles([]));
    }
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${full.projectId} AND cluster_id = 'left'`;
    await s.sql`UPDATE core.projects SET status = 'suspended' WHERE project_id = ${suspended.projectId}`;
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${gone.projectId}`;
    const counted = new Map<string, { spaces: number; documents: number; bytes: number }>();
    const order: string[] = [];
    for (let after = '', page = await readProjectCounts(s.db, after, 2); page.length > 0; page = await readProjectCounts(s.db, after, 2)) {
        assert.ok(page.length <= 2);
        for (const { project, incarnation, ...counts } of page) { order.push(project); counted.set(`${project}.${incarnation}`, counts); }
        after = page.at(-1)!.project;
    }
    const live = (await s.sql<{ id: string }[]>`SELECT project_id AS id FROM core.projects WHERE deleted_at IS NULL ORDER BY project_id`).map((row) => row.id);
    assert.deepEqual(order, live, 'each live project once');
    const of = (w: StageWorld) => counted.get(`${w.projectId}.${w.incarnation}`);
    assert.deepEqual([of(full), of(bare), of(suspended), of(gone)], [{ spaces: 2, documents: 2, bytes: Buffer.byteLength(texts.default + texts.second) },
        { spaces: 1, documents: 0, bytes: 0 }, { spaces: 1, documents: 0, bytes: 0 }, undefined]);
});

test('the projects gone since a round began are read from their lines, whoever deleted them, their rows there or not; an hour before it again, and every one where none was told', WAITS, async () => {
    await s.sql`DELETE FROM core.deletion_audits`;
    const since = Date.now();
    const line = async (ageMs: number, kind: string, actor = 'subject') => {
        const [project, incarnation] = [`prj_${randomUUID().replaceAll('-', '').slice(0, 24)}`, randomUUID()];
        const at = new Date(since - ageMs);
        await s.sql`INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind, occurred_at, expires_at)
            VALUES (${project}, ${incarnation}, ${actor}, 'TEST-actor', ${kind}, ${at}, ${at}::timestamptz + interval '365 days')`;
        return `${project}.${incarnation}`;
    };
    const [after1, after2, within, before] = [await line(-MINUTE_MS, 'project'), await line(-MINUTE_MS, 'project', 'system'), await line(GONE_AGAIN_MS - MINUTE_MS, 'project'), await line(GONE_AGAIN_MS + MINUTE_MS, 'project')];
    await line(-MINUTE_MS, 'space');
    const read = async (from: number | null) => {
        const found: ProjectGone[] = [];
        for (let page = await readProjectsGone(s.db, from, null, 2); page.length > 0; page = await readProjectsGone(s.db, from, page.at(-1)!.line, 2)) found.push(...page);
        return found.map((each) => `${each.project}.${each.incarnation}`).sort();
    };
    assert.deepEqual(await read(since), [after1, after2, within].sort());
    assert.deepEqual(await read(null), [after1, after2, within, before].sort());
});

const LEFT = T0;
const HOUR_MS = 3_600_000;

/** A grant of `subject` in the world's project, or a membership in its Space, given at `at`. */
const granted = (w: StageWorld, subject: string, at: number) => s.sql`WITH u AS (INSERT INTO core.users (subject) VALUES (${subject}) ON CONFLICT DO NOTHING)
    INSERT INTO core.project_admins (project_id, subject, granted_by, granted_at) VALUES (${w.projectId}, ${subject}, ${w.owner}, ${new Date(at)})`;
const memberSince = (w: StageWorld, subject: string, at: number) => s.sql`UPDATE core.cluster_members SET added_at = ${new Date(at)} WHERE project_id = ${w.projectId} AND subject = ${subject}`;

/** Who holds what in the world's project: its owner, the live grants, the live memberships. */
async function people(w: StageWorld): Promise<unknown> {
    const [row] = await s.sql<{ owner: string; admins: string[] | null; members: string[] | null }[]>`SELECT p.owner_id AS owner,
        (SELECT array_agg(subject ORDER BY subject) FROM core.project_admins g WHERE g.project_id = p.project_id AND g.revoked_at IS NULL) AS admins,
        (SELECT array_agg(subject ORDER BY subject) FROM core.cluster_members m WHERE m.project_id = p.project_id AND m.deleted_at IS NULL) AS members
        FROM core.projects p WHERE p.project_id = ${w.projectId}`;
    return [row!.owner, row!.admins ?? [], row!.members ?? []];
}
const lines = async (w: StageWorld) => (await s.sql<{ line: string }[]>`SELECT actor_kind || ' ' || actor_id || ' ' || action || ' ' || target_doc_path AS line
    FROM core.audit_logs WHERE project_id = ${w.projectId}`).map((each) => each.line).sort();
const follow = (leaseId: string, { subject, ...due }: FollowDue) => new PostgresSessionStore(s.db).forSubject(subject, 'revoke', (tx) => tx.followAccount({ ...due, leaseId, at: T0 + HOUR_MS }));

test('an owner named in another\'s place, and who left the account: found by one read and written once, a line each of the account service\'s; told again nothing is due, and nothing else is touched', WAITS, async () => {
    const w = await stageWorld(s);
    const [heir, leaver, stays] = ['TEST-heir', 'TEST-leaver', 'TEST-stays'].map((name) => `${name}-${w.projectId}`) as [string, string, string];
    await granted(w, leaver, LEFT - HOUR_MS);
    await granted(w, stays, LEFT - HOUR_MS);
    await granted(w, w.owner, LEFT - HOUR_MS);
    await memberSince(w, w.member, LEFT);
    await memberSince(w, w.writer, LEFT + 1);
    const at = { project: w.projectId, incarnation: w.incarnation };
    const leavers = [w.owner, leaver, w.member, w.writer, `TEST-unknown-${w.projectId}`].map((subject) => ({ subject, leftAt: LEFT }));
    const page = [{ ...at, owner: heir, leavers }];
    const due = await readFollowsDue(s.db, page);
    assert.deepEqual(due, [{ ...at, subject: leaver, owner: null, leftAt: LEFT }, { ...at, subject: w.member, owner: null, leftAt: LEFT }, { ...at, subject: w.owner, owner: heir, leftAt: LEFT }]
        .sort((a, b) => (a.subject < b.subject ? -1 : 1)), 'the owner once for both; not who joined a Space after leaving, nor one it does not know');
    const held = await lease();
    const before = await people(w);
    for (const each of due) assert.equal(await follow(randomUUID(), each), null, 'another lease');
    assert.deepEqual([await people(w), await lines(w)], [before, []], 'nothing by a worker that lost the port');
    const came = new Map<string, unknown>();
    for (const each of due) came.set(each.subject, await follow(held, each));
    assert.deepEqual([came.get(w.owner), came.get(leaver), came.get(w.member)],
        [{ owner: true, grant: true, memberships: 0 }, { owner: false, grant: true, memberships: 0 }, { owner: false, grant: false, memberships: 1 }]);
    assert.deepEqual(await people(w), [heir, [stays], [w.writer]]);
    assert.deepEqual(await lines(w), [`system accounts administrator_removed project_admins:${leaver}`, `system accounts administrator_removed project_admins:${w.owner}`,
        `system accounts member_removed cluster_members:default:${w.member}`, `system accounts owner_changed projects:${w.projectId}:${heir}`].sort());
    assert.deepEqual(await readFollowsDue(s.db, page), [], 'told again');
    for (const each of due) assert.deepEqual(await follow(held, each), { owner: false, grant: false, memberships: 0 }, 'written again');
    assert.equal((await lines(w)).length, 4);
});

test('no owner told moves none, nor another incarnation, nor a project deleted; one told twice in a page has its last word; a grant given after they left stays', WAITS, async () => {
    const [quiet, anew, gone, twice] = [await stageWorld(s), await stageWorld(s), await stageWorld(s), await stageWorld(s)];
    await granted(quiet, 'TEST-returned', LEFT + 1);
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${gone.projectId}`;
    const at = (w: StageWorld, owner: string | null, incarnation = w.incarnation) => ({ project: w.projectId, incarnation, owner, leavers: [{ subject: 'TEST-returned', leftAt: LEFT }] });
    assert.deepEqual(await readFollowsDue(s.db, []), []);
    const due = await readFollowsDue(s.db, [at(quiet, null), at(anew, 'TEST-heir', randomUUID()), at(gone, 'TEST-heir'), at(twice, 'TEST-first'), at(twice, 'TEST-last')]);
    assert.deepEqual(due, [{ project: twice.projectId, incarnation: twice.incarnation, subject: twice.owner, owner: 'TEST-last', leftAt: null }]);
    const held = await lease();
    for (const each of [{ ...due[0]!, incarnation: randomUUID() }, { ...due[0]!, subject: twice.writer }, { ...due[0]!, project: gone.projectId, incarnation: gone.incarnation, subject: gone.owner }]) {
        assert.deepEqual(await follow(held, each), { owner: false, grant: false, memberships: 0 });
    }
    assert.deepEqual([await readProjectStatus(s.db, twice.project), await readProjectStatus(s.db, gone.project), await readProjectStatus(s.db, { id: twice.projectId, incarnation: randomUUID() })], ['active', null, null]);
});
