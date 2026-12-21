// The watch's round on a real cluster (database.ts), by the psql the suites are given (GENESYSBRAIN_PSQL): read-only, it reads the marks
// past their kept period, an erasure unfinished, the ingest's oldest ready job, the statements waiting on a lock, and the worker's listening
// by the LISTEN its connection last sent, through the product's own listening; its kept periods and channels are the core's.
//
// @lesson -- red where the round misses a mark, a job, a statement waiting on a lock or a channel the worker stopped listening on, where it
// may write, where a read that failed is said otherwise than by its code -- psql's words or an answer of another form -- or leaves its
// timer armed, where a psql that does not answer outlives the round's ten seconds, or where its kept periods or channels drift from the core's.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type postgres from 'postgres';
import { connectDatabase } from '../../packages/db/src/index.ts';
import { DELETION_KEPT_MS } from '../../services/core/src/repositories/deletions.ts';
import { INGEST_JOBS_CHANNEL } from '../../services/core/src/repositories/ingestJobs.ts';
import { ERASURES_CHANNEL } from '../../services/core/src/repositories/personErasures.ts';
import { DELETIONS_CHANNEL, IDENTITY_STEPS_CHANNEL } from '../../services/core/src/repositories/stepAsks.ts';
import { UPKEEP_CHANNEL } from '../../services/core/src/repositories/upkeep.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { END_USER_KEPT_MS } from '../../services/core/src/worker/deletionRunner.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { enqueueIngestJob } from '../../services/core/src/repositories/testing/maskedJob.ts';
import { KEPT_MS, psqlFailure, readRound, roundEnv, roundOf, WORKER_CHANNELS } from './database.ts';
import { DEFAULT_BOUNDS, evaluate, type Check } from './states.ts';

const byKey = (checks: readonly Check[]): Record<string, Check> => Object.fromEntries(checks.map((c) => [c.key, c]));
/** An erasure of the project `prj` confirmed two hours ago and put off, after `failure`, until half an hour from now. */
const erasure = (q: postgres.TransactionSql, n: number, failure: string) => q`INSERT INTO core.person_erasures (project_id, erasure_id, generation, identity,
    identities, step, confirmed_by, confirmed_at, idempotency_key_digest, request_fingerprint, available_at, attempts, last_failure)
    VALUES (${projectIdOf('watch')}, ${`era_${String(n).repeat(32)}`}, 0, 'idn_watch', '["idn_watch"]'::jsonb, 0, 'owner', now() - interval '2 hours',
    ${String(n).repeat(64)}, ${String(n).repeat(64)}, now() + interval '30 minutes', 1, ${failure})`;
/** The psql the suites are given, else the one on their PATH. */
const PSQL = process.env['GENESYSBRAIN_PSQL'] ?? 'psql';

let scratch: ScratchDatabase;
let pg: Record<string, string>;
before(async () => {
    scratch = await createScratchDatabase();
    const url = new URL(maintenanceUrl());
    pg = { PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: scratch.name };
});
after(async () => { await scratch?.drop(); });

test('the watch\'s kept periods and channels are the core\'s', () => {
    assert.deepEqual(KEPT_MS, { spaces: DELETION_KEPT_MS, projects: DELETION_KEPT_MS, endUsers: END_USER_KEPT_MS });
    assert.deepEqual([...WORKER_CHANNELS].sort(), [INGEST_JOBS_CHANNEL, IDENTITY_STEPS_CHANNEL, DELETIONS_CHANNEL, ERASURES_CHANNEL, UPKEEP_CHANNEL].sort());
});

test('@lesson the round reads the marks, the queue and the worker\'s listening as they are, and writes nothing', { timeout: 60_000 }, async () => {
    const empty = await readRound(pg, PSQL);
    assert.ok('round' in empty, JSON.stringify(empty));
    assert.deepEqual([empty.round.endUsers.n, empty.round.spaces.n, empty.round.projects.n, empty.round.erasures.n, empty.round.queue.n, empty.round.locks.n, empty.round.listening],
        [0, 0, 0, 0, 0, 0, []]);
    assert.equal(empty.round.archiving, false, 'the suites\' cluster archives nothing');

    // A project, its Space and an app's two end users, then the marks as a deletion stamps them: one end user and the Space a quarter of an
    // hour ago, the other end user now; and a job ready ten minutes.
    const prj = projectIdOf('watch');
    const space = spaceIdOf('watched');
    const w = searchWorld(scratch);
    await w.project(prj, 'owner');
    await w.space(prj, space);
    const keys = apiKeyWorld(scratch);
    const app = await keys.app(prj);
    const [early, late] = [await keys.endUser(prj, app), await keys.endUser(prj, app)];
    const [{ incarnation_id: incarnation }] = await scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${prj}`;
    await enqueueIngestJob(scratch.db, {
        jobId: `job_${'a'.repeat(32)}`, projectId: prj, clusterId: space, memoryId: 'b'.repeat(32), subject: 'owner', projectIncarnationId: incarnation,
        request: { source: { type: 'text', content: 'masked content' } }, idempotencyKeyDigest: 'c'.repeat(64), requestFingerprint: 'd'.repeat(64),
    }, new Date(Date.now() - 10 * 60_000));
    await scratch.sql.begin(async (q) => {
        await q.unsafe('SET LOCAL session_replication_role = replica');
        await q`UPDATE core.end_users SET created_at = now() - interval '1 hour', deleted_at = now() - interval '15 minutes' WHERE end_user_id = ${early}`;
        await q`UPDATE core.end_users SET deleted_at = now() WHERE end_user_id = ${late}`;
        await q`UPDATE core.clusters SET deleted_at = now() - interval '15 minutes' WHERE cluster_id = ${space}`;
        await erasure(q, 1, 'requests_in_flight');
    });
    const read = await readRound(pg, PSQL);
    assert.ok('round' in read, JSON.stringify(read));
    const r = read.round;
    assert.equal(r.endUsers.n, 2);
    assert.equal(r.spaces.n, 1);
    assert.equal(r.projects.n, 0);
    assert.deepEqual([r.queue.n, Math.round((Date.parse(r.now) - Date.parse(r.queue.oldest as string)) / 60_000)], [1, 10], 'the job ready ten minutes');
    const minutes = (iso: string | null) => Math.round((Date.parse(r.now) - Date.parse(iso as string)) / 60_000);
    assert.deepEqual([minutes(r.endUsers.oldest), minutes(r.spaces.oldest)], [15, 15], 'the oldest mark of each kind');
    const checks = byKey(evaluate({ health: {}, certificates: {}, memory: null, volumes: {}, gpus: null, round: read, copies: {} }, DEFAULT_BOUNDS, Date.parse(r.now)));
    assert.deepEqual([checks['deletions.endUsers']?.ok, checks['deletions.spaces']?.ok, checks['deletions.projects']?.ok], [false, false, true], '15 minutes: past 232 s and 120 s with ten minutes more');
    assert.equal(checks['worker.queue']?.ok, true, 'ten minutes: within the fifteen');
    assert.deepEqual([r.erasures.n, minutes(r.erasures.oldest), checks['deletions.erasures']?.ok], [1, -30, true], 'an erasure put off by design is due at its wait\'s end');
    await scratch.sql.begin(async (q) => { await q.unsafe('SET LOCAL session_replication_role = replica'); await erasure(q, 2, 'masker_unavailable'); });
    const failed = await readRound(pg, PSQL);
    assert.ok('round' in failed, JSON.stringify(failed));
    const failedChecks = byKey(evaluate({ health: {}, certificates: {}, memory: null, volumes: {}, gpus: null, round: failed, copies: {} }, DEFAULT_BOUNDS, Date.parse(failed.round.now)));
    assert.deepEqual([failed.round.erasures.n, Math.round((Date.parse(failed.round.now) - Date.parse(failed.round.erasures.oldest as string)) / 60_000), failedChecks['deletions.erasures']?.ok],
        [2, 120, false], 'one put off after a failure is due since its confirmation, two hours past the hour');

    // The worker's listening: the product's own listen, one connection a channel, read by the LISTEN it last sent; gone with it.
    const url = new URL(maintenanceUrl());
    url.pathname = `/${scratch.name}`;
    const handle = connectDatabase(url.toString(), { max: 1 });
    const listening = await handle.listen(DELETIONS_CHANNEL, { onNotify: () => {}, onListen: () => {} });
    try {
        const heard = await readRound(pg, PSQL);
        assert.ok('round' in heard);
        assert.deepEqual(heard.round.listening, [DELETIONS_CHANNEL]);
    } finally {
        await listening.stop();
        await handle.close();
    }
    for (let i = 0; i < 50; i += 1) {
        const left = await readRound(pg, PSQL);
        if ('round' in left && left.round.listening.length === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.notEqual(i, 49, 'the channel no longer listened, once its connection closed');
    }

    // Read-only: the round's sessions refuse a write.
    const write = spawnSync(PSQL, ['-X', '-q', '-A', '-t', '-c', 'CREATE TABLE core.watch_wrote (n int)'], { env: roundEnv(pg), encoding: 'utf8' });
    assert.notEqual(write.status, 0);
    assert.match(write.stderr, /read-only transaction/);
    assert.deepEqual(await readRound({ ...pg, PGPASSWORD: 'not the password', PGUSER: 'genesysbrain_repository_test_nobody' }, PSQL), { why: 'refused' });
});

test('@lesson the round reads the statements waiting on a lock, how many and the oldest\'s start, and none once the lock is let go', { timeout: 60_000 }, async () => {
    // A table of the lesson's own, which the round does not read: one session holds it, another's statement waits on it.
    await scratch.sql`CREATE TABLE public.watch_lock_lesson (n int)`;
    const holder = await scratch.sql.reserve();
    const waiter = await scratch.sql.reserve();
    try {
        await holder`BEGIN`;
        await holder`LOCK TABLE public.watch_lock_lesson IN ACCESS EXCLUSIVE MODE`;
        const sent = Date.now();
        const waiting = waiter`SELECT count(*) FROM public.watch_lock_lesson`.execute();
        let locks = { n: 0, oldest: null as string | null };
        for (let i = 0; i < 50 && locks.n === 0; i += 1) {
            const read = await readRound(pg, PSQL);
            assert.ok('round' in read, JSON.stringify(read));
            locks = read.round.locks;
            if (locks.n === 0) await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.equal(locks.n, 1, 'the statement waiting on the lock');
        assert.ok(Math.abs(Date.parse(locks.oldest as string) - sent) < 5_000, `its start: ${locks.oldest}`);
        await holder`ROLLBACK`;
        await waiting;
        const after = await readRound(pg, PSQL);
        assert.ok('round' in after);
        assert.deepEqual(after.round.locks, { n: 0, oldest: null });
    } finally {
        holder.release();
        waiter.release();
        await scratch.sql`DROP TABLE IF EXISTS public.watch_lock_lesson`;
    }
});

test('@lesson the round\'s read says why it was not by its code alone: libpq\'s failures each their own, any other words psql\'s exit status, an answer of another form malformed, a psql not there unresolved; no timer left armed', { timeout: 30_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-watch-round-'));
    const psql = (name: string, body: string): string => {
        writeFileSync(join(root, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 });
        return join(root, name);
    };
    const armed = (): number => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;
    try {
        const held = armed();
        const refused = String.raw`printf 'psql: error: connection to server at "127.0.0.1", port 5432 failed: Connection refused
	Is the server running on that host and accepting TCP/IP connections?
' >&2; exit 2`;
        assert.deepEqual(await readRound({}, psql('refused', refused)), { why: 'refused' });
        assert.deepEqual(await readRound({}, psql('words', String.raw`printf 'psql: error: TEST remote words
' >&2; exit 2`)), { why: 'status', status: 2 });
        assert.deepEqual(await readRound({}, psql('silent', 'exit 3')), { why: 'status', status: 3 });
        assert.deepEqual(await readRound({}, psql('other', 'printf "TEST remote words"')), { why: 'malformed' });
        assert.deepEqual(await readRound({}, psql('form', `printf '%s' '${JSON.stringify({ now: 'TEST remote words' })}'`)), { why: 'malformed' });
        assert.equal(armed(), held, 'psql ended: the timer of its bound cleared');
        assert.deepEqual(await readRound({}, join(root, 'none')), { why: 'unresolved' });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a psql that does not answer is killed at the round\'s ten seconds, in virtual time', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'gb-watch-round-'));
    try {
        writeFileSync(join(root, 'psql'), '#!/bin/sh\nexec sleep 5\n', { mode: 0o700 });
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const read = readRound({}, join(root, 'psql'));
        t.mock.timers.tick(10_000);
        assert.deepEqual(await read, { why: 'timeout' }, 'killed at its bound');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson libpq\'s failures each by their kind, as psql writes them in the C locale: a bound, a name or socket of nothing, a refusal, a handshake, a connection closed', () => {
    const at = 'psql: error: connection to server at "database" (10.0.0.1), port 5432 failed:';
    const kinds: Array<[string, string]> = [
        [`${at} timeout expired`, 'timeout'], ['psql:<stdin>:1: ERROR:  canceling statement due to statement timeout', 'timeout'],
        ['psql:<stdin>:1: ERROR:  canceling statement due to lock timeout', 'timeout'],
        ['psql: error: could not translate host name "database" to address: Name or service not known', 'unresolved'],
        ['psql: error: connection to server on socket "/run/x/.s.PGSQL.5432" failed: No such file or directory', 'unresolved'],
        [`${at} Connection refused`, 'refused'], [`${at} FATAL:  password authentication failed for user "svc_core"`, 'refused'],
        [`${at} fe_sendauth: no password supplied`, 'refused'], [`${at} FATAL:  no pg_hba.conf entry for host "10.0.0.2"`, 'refused'],
        [`${at} FATAL:  role "svc_core" does not exist`, 'refused'], [`${at} FATAL:  database "genesysbrain" does not exist`, 'refused'],
        [`${at} SSL error: certificate verify failed`, 'tls'], ['psql: error: server closed the connection unexpectedly', 'closed'],
        ['FATAL:  terminating connection due to administrator command', 'closed'],
    ];
    for (const [stderr, kind] of kinds) assert.equal(psqlFailure(stderr, 2).why, kind, stderr);
    assert.deepEqual(psqlFailure('psql:<stdin>:1: ERROR:  relation "core.ingest_jobs" does not exist', 1), { why: 'status', status: 1 }, 'a statement\'s error');
    assert.deepEqual(psqlFailure('TEST remote words', null), { why: 'other' });
});

test('@lesson the round\'s answer read of its form alone: each count a whole number, each instant one, the channels names', () => {
    const marks = { n: 0, oldest: null };
    const round = { now: '2026-12-18T12:00:00.123456+00:00', spaces: marks, projects: marks, endUsers: { n: 2, oldest: '2026-12-18T11:00:00+00:00' }, erasures: marks, queue: marks,
        listening: ['core_deletions'], locks: marks, archiver: { archived: 3, failed: 0, lastArchivedAt: '2026-12-18T11:59:00.5Z', lastFailedAt: null }, archiving: true };
    assert.deepEqual(roundOf(round), round);
    const wrong: Array<[string, unknown]> = [
        ['now', 'TEST remote words'], ['now', '2026-02-31T12:00:00Z'], ['spaces', { n: -1, oldest: null }], ['projects', { n: 1.5, oldest: null }], ['locks', undefined],
        ['endUsers', { n: 1, oldest: 'TEST remote words' }], ['listening', ['core_deletions', 7]], ['listening', 'core_deletions'], ['archiving', 'on'],
        ['archiver', { archived: 3, failed: '0', lastArchivedAt: null, lastFailedAt: null }], ['archiver', { archived: 3, failed: 0, lastArchivedAt: 'TEST', lastFailedAt: null }],
    ];
    for (const [field, value] of wrong) assert.equal(roundOf({ ...round, [field]: value }), null, `${field}: ${JSON.stringify(value)}`);
    for (const value of [null, [], 'TEST remote words', 7]) assert.equal(roundOf(value), null, JSON.stringify(value));
});
