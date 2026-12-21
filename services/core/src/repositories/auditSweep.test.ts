// The audit's sweep (auditSweep.ts) on the real schema: a line past its life deleted, the oldest first and a batch at a time; a line
// within its life kept, a second short of its end; a change of the policy kept past any year, and taken with its project alone; a
// release's line and a deletion's left by their project's deletion, and deleted at their term among the audit log's by their ends. Lines
// are written relative to the server's clock, the one their life is stamped on and the sweep reads. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { sweepAuditLogs } from './auditSweep.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

let projects = 0;

/** A project of its own, and its owner. */
async function project(): Promise<string> {
    const n = ++projects;
    const projectId = `prj_sweep${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${`owner-sweep${n}`})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${`owner-sweep${n}`}, 'TEST sweep')`;
    return projectId;
}

/** A line of `projectId` named `path`, its act `agoS` seconds before the server's now and its end `endS` seconds after it, or never. */
async function line(projectId: string, path: string, agoS: number, endS: number | 'never'): Promise<void> {
    const policy = endS === 'never';
    await s.sql`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, after_state, occurred_at, expires_at)
        VALUES (${projectId}, 'subject', 'owner', ${policy ? 'exit_switch_changed' : 'project_updated'}, 'probe', ${path}, ${policy ? 'on_request' : null}, ${policy ? 'forbidden' : null},
            pg_catalog.now() - pg_catalog.make_interval(secs => ${agoS}),
            CASE WHEN ${policy} THEN 'infinity'::pg_catalog.timestamptz ELSE pg_catalog.now() + pg_catalog.make_interval(secs => ${policy ? 0 : endS}) END)`;
}

const kept = async (projectId: string) => (await s.sql<Array<{ path: string }>>`SELECT target_doc_path AS path FROM core.audit_logs
    WHERE project_id = ${projectId} ORDER BY target_doc_path`).map((row) => row.path);

// @lesson -- red with a release's line tied to its project by a key that cascades, which took it with the project before its term, and
// with the releases' lines left out of the sweep, which then kept them for ever. First in the file: no other test's line has ended yet.
test('@lesson a release\'s line outlives its project\'s deletion to its term: the deletion leaves it, and the sweep deletes it at its term and not a second before, the oldest end first among the audit log\'s lines, a batch at a time', async () => {
    const [gone, live] = [await project(), await project()];
    await s.db.transaction(async (tx) => {
        // Written in the sweep's own transaction, whose now() its every statement reads: each term exactly where its name says.
        const released = (destination: string, endS: number) => tx.execute(sql`INSERT INTO core.release_audits (project_ref, project_incarnation_id, actor_kind,
                actor_id, released_to, tags, destination, occurred_at, expires_at)
            SELECT p.project_id, p.incarnation_id, 'subject', 'owner', 'session:probe:answer', ARRAY['[PERSON_0123456789abcdef]'], ${destination},
                pg_catalog.now() - interval '400 days', pg_catalog.now() + pg_catalog.make_interval(secs => ${endS})
            FROM core.projects p WHERE p.project_id = ${gone}`);
        const lines = async () => (await tx.execute<{ line: string }>(sql`SELECT destination AS line FROM core.release_audits WHERE project_ref = ${gone}
            UNION ALL SELECT target_doc_path FROM core.audit_logs WHERE project_id = ${live} ORDER BY 1`)).map((row) => row.line);
        await released('a-past-three-seconds', -3);
        await released('c-at-its-term', 0);
        await released('d-a-second-short', 1);
        await tx.execute(sql`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, occurred_at, expires_at)
            VALUES (${live}, 'subject', 'owner', 'project_updated', 'probe', 'b-audit-past-two-seconds', pg_catalog.now() - interval '400 days',
                pg_catalog.now() - interval '2 seconds')`);
        await tx.execute(sql`DELETE FROM core.projects WHERE project_id = ${gone}`);
        assert.deepEqual(await lines(), ['a-past-three-seconds', 'b-audit-past-two-seconds', 'c-at-its-term', 'd-a-second-short'], 'the project\'s deletion leaves them');
        assert.equal(await sweepAuditLogs(tx, 1), 1, 'one, the batch');
        assert.deepEqual(await lines(), ['b-audit-past-two-seconds', 'c-at-its-term', 'd-a-second-short'], 'the oldest end first');
        assert.equal(await sweepAuditLogs(tx, 1), 1, 'one, the batch');
        assert.deepEqual(await lines(), ['c-at-its-term', 'd-a-second-short'], 'the audit log\'s line, the next oldest end');
        assert.equal(await sweepAuditLogs(tx, 10), 1, 'what is left past its term');
        assert.equal(await sweepAuditLogs(tx, 10), 0, 'nothing more');
        assert.deepEqual(await lines(), ['d-a-second-short'], 'the line a second short of its term kept');
        await tx.execute(sql`DELETE FROM core.release_audits WHERE project_ref = ${gone}`);
    });
});

// @lesson -- red with the deletions' lines left out of the sweep (auditSweep.ts, `deleted`), which then kept them for ever. Second in the
// file, after the first's own cleanup: no other test's line has ended yet.
test('@lesson a deletion\'s line outlives its project\'s deletion to its term, and the sweep deletes it at its term, the oldest end first, a batch at a time', async () => {
    const gone = await project();
    await s.db.transaction(async (tx) => {
        // Written in the sweep's own transaction, whose now() its every statement reads: each term exactly where it is said.
        const deleted = (kind: string, endS: number) => tx.execute(sql`INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id,
                kind, occurred_at, expires_at)
            SELECT p.project_id, p.incarnation_id, 'subject', 'owner', ${kind}, pg_catalog.now() - interval '400 days', pg_catalog.now() + pg_catalog.make_interval(secs => ${endS})
            FROM core.projects p WHERE p.project_id = ${gone}`);
        const lines = async () => (await tx.execute<{ kind: string }>(sql`SELECT kind FROM core.deletion_audits WHERE project_ref = ${gone} ORDER BY expires_at`))
            .map((row) => row.kind);
        await deleted('document', -2);
        await deleted('space', 0);
        await deleted('project', 1);
        await tx.execute(sql`DELETE FROM core.projects WHERE project_id = ${gone}`);
        assert.deepEqual(await lines(), ['document', 'space', 'project'], 'the project\'s deletion leaves them');
        assert.equal(await sweepAuditLogs(tx, 1), 1, 'one, the batch');
        assert.deepEqual(await lines(), ['space', 'project'], 'the oldest end first');
        assert.equal(await sweepAuditLogs(tx, 10), 1, 'what is left past its term');
        assert.deepEqual(await lines(), ['project'], 'the line a second short of its term kept');
        await tx.execute(sql`DELETE FROM core.deletion_audits WHERE project_ref = ${gone}`);
    });
});

test('@lesson a line past its life is deleted, the oldest end first, a batch at a time; one within its life is kept, a second short of its end; a change of the policy is kept past any year', async () => {
    const p = await project();
    const year = 365 * 86_400;
    await line(p, 'a-past-two-days', year + 2 * 86_400, -2 * 86_400);
    await line(p, 'b-past-a-second', year + 1, -1);
    await line(p, 'c-within-a-second', year - 1, 1);
    await line(p, 'd-written-now', 0, year);
    await line(p, 'e-policy-two-years-ago', 2 * year, 'never');
    assert.equal(await sweepAuditLogs(s.db, 1), 1, 'one, the batch');
    assert.deepEqual(await kept(p), ['b-past-a-second', 'c-within-a-second', 'd-written-now', 'e-policy-two-years-ago'], 'the oldest end first');
    assert.equal(await sweepAuditLogs(s.db, 10), 1, 'what is left past its life');
    assert.equal(await sweepAuditLogs(s.db, 10), 0, 'nothing more');
    assert.deepEqual(await kept(p), ['c-within-a-second', 'd-written-now', 'e-policy-two-years-ago'], 'the lines within their life, and the policy\'s');
});

test('a change of the policy lives as long as its project: the sweep keeps it, the project\'s deletion takes it, and another project\'s lines are untouched', async () => {
    const [gone, other] = [await project(), await project()];
    await line(gone, 'policy', 3 * 365 * 86_400, 'never');
    await line(other, 'policy', 3 * 365 * 86_400, 'never');
    assert.equal(await sweepAuditLogs(s.db, 10), 0);
    assert.deepEqual([await kept(gone), await kept(other)], [['policy'], ['policy']]);
    await s.sql`DELETE FROM core.projects WHERE project_id = ${gone}`;
    assert.deepEqual([await kept(gone), await kept(other)], [[], ['policy']], 'taken with its project alone');
});
