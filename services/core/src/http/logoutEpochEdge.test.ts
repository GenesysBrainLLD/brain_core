// The logout's epoch at the edge's door (services/core/src/repositories/logoutEpoch.ts): an ingest the edge admitted before a kill of its
// subject, and enqueued after the kill on its ticket, writes nothing -- the enqueue's refusal a dead credential's, 401 --; the same sequence
// with no kill is enqueued. On the core's internal listener as the masker calls it, its service identity on the channel, each sequence held
// by gates and held transactions, never by a clock: THE DOORS, each kill and none; EVERY ORDER of an ingest's admission, whose statement
// reads its order (a1), and its enqueue (a3) among a logout everywhere's end at the provider (k1) and its revocation's commit (k2), a job
// written exactly where the enqueue came before the kill's commit; THE SUBJECT'S LOCK, which puts a kill and an enqueue in a line, first
// come first served, and the epoch's row, which the enqueue reads again after its wait: both orders on held transactions; an enqueue
// waiting on the Space's row, holding the lock; an enqueue behind a kill waiting for one in flight; another subject's kill, waiting for
// none of it; the admission of a subject with its row, waiting for no kill; two first admissions of one subject at once, the second
// waiting for the first's row and writing nothing over it; a subject with no row; and a kill on a replica whose clock disagrees by minutes.

import { test, type TestContext } from 'node:test';
import { heldWaiters } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import type { SessionTerminator } from '../../../../packages/auth-server/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { readEdgeAdmission } from '../repositories/edgeAdmission.ts';
import { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';
import { insertEdgeChild } from '../repositories/testing/edgeCredentials.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import type { SessionStore, SubjectTransaction } from '../session/ports.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { at, drive, interleavings, named, point, type Point } from '../session/testing/sequences.ts';
import { verifyTicket } from './admissionTicket.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

const KILLS = ['the logout everywhere', 'the closure of a compromise', 'the bar and its readmission'] as const;
type Kill = typeof KILLS[number];
const MINUTE = 60_000;

const digest = (text: string): string => createHash('sha256').update(text).digest('hex');
let made = 0;

/** A member of a project's Space, signed in, and a child of its session for the REST edge: what the edge admits an ingest with. */
async function memberWithChild(h: Harness, label: string) {
    const tag = `${++made}-${label.replace(/\W+/g, '-')}`.slice(0, 60);
    const project = `TEST-epoch-${tag}`;
    const subject = `TEST-member-${tag}`;
    const w = rows(h);
    await w.project(project, 'TEST-owner');
    await w.space(project, 'default');
    await w.member(project, 'default', subject);
    return { project, subject, ...await childOf(h, subject) };
}

/** A sign-in of `subject` and a child of its session. */
async function childOf(h: Harness, subject: string) {
    const { bearer: mother } = await h.signIn(subject);
    const [row] = await h.scratch.sql`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
    const child = `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;
    await insertEdgeChild(h.database.db, row.session_id, {
        tokenHash: bearerSecretHash(child), subject, createdAt: new Date(h.clock.now()), expiresAt: new Date(h.clock.now() + 900_000),
    });
    return { child };
}

/** The edge's admission of an ingest under `key`, as the masker asks it. */
const admit = (h: Harness, project: string, child: string, key: string) => h.request('POST', '/v1/edge/admission', {
    service: SERVICE_IDENTITY.masker,
    body: { credentialDigest: digest(child), audience: 'edge-rest', projectId: project, spaceId: 'default', operation: 'ingest', idempotencyKeyDigest: digest(key) },
});

/** The enqueue on the admission's ticket, as the masker sends it: the operation's key the ticket's digest alone. */
const enqueue = (h: Harness, project: string, ticket: string) => h.request('POST', '/v1/ingest', {
    service: SERVICE_IDENTITY.masker,
    headers: { [ADMISSION_TICKET_HEADER]: ticket, 'x-memory-project-id': project, 'x-memory-cluster-id': 'default' },
    body: { source: { type: 'text', content: 'TEST content', memoryId: randomBytes(16).toString('hex').replace(/^./, '1'), entityAnchors: [], epoch: 0 }, sealed: sealedFor([]) },
});

/** The subject's writes' jobs: each write's page, held, its version's first stage beside it (the ingest by document's receipt) not among them. */
const jobsOf = async (h: Harness, subject: string): Promise<number> => {
    const [jobs] = await h.scratch.sql`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE actor_id = ${subject} AND kind = 'page'`;
    return jobs.n as number;
};

/** The kill, as its caller makes it: the account's operation, an operator's, or the honest client's closure at the exchange. */
async function kill(h: Harness, which: Kill | 'no kill', subject: string, now: () => number = h.clock.now): Promise<void> {
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(h.database.db), terminator: h.idp.terminator, now });
    if (which === 'the logout everywhere') await subjects.revokeSubject(subject);
    if (which === 'the bar and its readmission') {
        await subjects.barSubject(subject);
        assert.equal(await subjects.readmitSubject(subject), true);
    }
    if (which === 'the closure of a compromise') await h.signIn(subject, { closeCompromise: true });
}

for (const which of [...KILLS, 'no kill'] as const) {
    test(`the edge's door, ${which}: an ingest admitted before it and enqueued after it on its ticket ${which === 'no kill' ? 'is enqueued (the control)' : 'writes nothing, a dead credential\'s 401'}`, { timeout: 60_000 }, async (t) => {
        const h = await startHarness();
        t.after(() => h.close());
        const { project, subject, child } = await memberWithChild(h, which);
        const key = `TEST-epoch-key-${made}`;
        const admitted = await admit(h, project, child, key);
        assert.equal(admitted.status, 200, JSON.stringify(admitted.body));
        await kill(h, which, subject);
        const enqueued = await enqueue(h, project, (admitted.body as { ticket: string }).ticket);
        const jobs = await jobsOf(h, subject);
        if (which === 'no kill') {
            assert.deepEqual({ status: enqueued.status, jobs }, { status: 202, jobs: 1 }, 'the same sequence with no kill is enqueued');
            return;
        }
        assert.deepEqual({ status: enqueued.status, code: (enqueued.body as { code?: string }).code, jobs }, { status: 401, code: 'unauthorized', jobs: 0 },
            'an ingest admitted before the kill writes nothing after it');
        assert.equal(h.answered.at(-1)?.outcome?.reason, 'begun_before_kill');
    });
}

type Name = 'a1' | 'a3' | 'k1' | 'k2';
const RACES = interleavings<Name>(['a1', 'a3'], ['k1', 'k2']);
const earlier = (sequence: readonly Name[], x: Name, y: Name): boolean => sequence.indexOf(x) < sequence.indexOf(y);

test('every order of an ingest at the edge and a logout everywhere: a job is written exactly where the enqueue came before the kill\'s commit -- the admission after it finds the credential dead, an enqueue after it the epoch past its ticket', { timeout: 300_000 }, async (t) => {
    assert.equal(RACES.length, 6);
    const h = await startHarness();
    t.after(() => h.close());
    const real = new PostgresSessionStore(h.database.db);
    const results: Record<string, string> = {};
    const wanted: Record<string, string> = {};
    for (const sequence of RACES) {
        const { project, subject, child } = await memberWithChild(h, named(sequence));
        const key = `TEST-epoch-key-${made}`;
        const points: Record<Name, Point> = { a1: point(), a3: point(), k1: point(), k2: point() };
        const ingest = (async () => {
            const admitted = await at(points.a1, () => admit(h, project, child, key));
            if (admitted.status !== 200) return `admission ${admitted.status}`;
            const enqueued = await at(points.a3, () => enqueue(h, project, (admitted.body as { ticket: string }).ticket));
            return `enqueue ${enqueued.status}${enqueued.status === 401 ? ` ${String(h.answered.at(-1)?.outcome?.reason)}` : ''}`;
        })();
        const killStore: SessionStore = {
            resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
            readmit: (s) => real.readmit(s), holdsKey: (s, thumbprint) => real.holdsKey(s, thumbprint), logoutOrder: () => real.logoutOrder(),
            forSubject: (s, lock, work) => at(points.k2, () => real.forSubject(s, lock, work)),
        };
        const terminator: SessionTerminator = { endSessions: (s, options) => at(points.k1, () => h.idp.terminator.endSessions(s, options)) };
        const killed = createSubjectSessions({ store: killStore, terminator, now: h.clock.now }).revokeSubject(subject);
        await drive(sequence, points, { a1: ingest, a3: ingest, k1: killed, k2: killed });
        await killed;
        results[named(sequence)] = `${await ingest}, ${await jobsOf(h, subject)} job`;
        wanted[named(sequence)] = earlier(sequence, 'k2', 'a1') ? 'admission 401, 0 job'
            : earlier(sequence, 'k2', 'a3') ? 'enqueue 401 begun_before_kill, 0 job' : 'enqueue 202, 1 job';
    }
    assert.deepEqual(results, wanted);
});

/** The backends of the harness's database that wait for a lock: each one's pid, what it waits on, and the start of its statement. */
async function waiters(h: Harness): Promise<ReadonlyArray<{ readonly pid: number; readonly event: string; readonly query: string }>> {
    return heldWaiters(h.scratch.sql, h.scratch.name);
}

/** A row's lock, or its holder's transaction, as a statement queued behind another's on a row waits for it. */
const ON_A_ROW: readonly string[] = ['transactionid', 'tuple'];

/**
 * Polls the waiters, as the suites poll pg_stat_activity, until `done` settles -- 'finished' -- or a backend not among `known` waits for a
 * lock -- 'waited', with its pid and what it waits on: 'advisory', the subject's lock; 'transactionid' or 'tuple', a row's --; 'stuck' at
 * the suite's bound, which only ends a run that met neither. A lesson reads the wait from it, red at once on a lock other than the one it holds.
 */
async function met(t: TestContext, h: Harness, done: Promise<unknown>, known: ReadonlySet<number> = new Set())
    : Promise<{ readonly outcome: 'finished' | 'waited' | 'stuck'; readonly pid: number | null; readonly event: string | null }> {
    let settled = false;
    done.then(() => { settled = true; }, () => { settled = true; });
    for (const deadline = Date.now() + 10_000; ;) {
        if (settled) return { outcome: 'finished', pid: null, event: null };
        const waiting = (await waiters(h)).find((w) => !known.has(w.pid));
        if (waiting !== undefined) return { outcome: 'waited', pid: waiting.pid, event: waiting.event };
        if (Date.now() > deadline || t.signal.aborted) return { outcome: 'stuck', pid: null, event: null };
        await new Promise((r) => setTimeout(r, 5));
    }
}

/** What `done` came to beside the waiters, and on what lock it waited: [outcome, the wait's event]. */
const meeting = async (t: TestContext, h: Harness, done: Promise<unknown>, known: ReadonlySet<number> = new Set()) => {
    const seen = await met(t, h, done, known);
    return [seen.outcome, seen.event] as const;
};

/** A store whose next revocation stops after `step`, holding what it took, until released. */
function stoppingKill(real: SessionStore, step: keyof SubjectTransaction) {
    const arrived = point();
    const held = point();
    let first = true;
    const store: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (s) => real.readmit(s), holdsKey: (s, thumbprint) => real.holdsKey(s, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (s, lock, work) => real.forSubject(s, lock, (tx) => work(!first || lock !== 'revoke' ? tx : new Proxy(tx, {
            get(target, prop, receiver) {
                const value: unknown = Reflect.get(target, prop, receiver);
                if (typeof value !== 'function') return value;
                if (prop !== step) return value.bind(target);
                return async (...args: unknown[]) => {
                    const result: unknown = await value.apply(target, args);
                    first = false;
                    arrived.end();
                    await held.opened;
                    return result;
                };
            },
        }))),
    };
    return { store, arrived: arrived.ended, release: () => held.open() };
}

/**
 * An enqueue of `subject` on the admission's `ticket`, the product's statement run in a transaction the suite holds open: what an enqueue
 * in flight holds -- the subject's lock, shared, and its epoch's row FOR SHARE --, until released. Its ticket's order beside it.
 */
async function heldEnqueue(h: Harness, project: string, subject: string, ticket: string, key: string) {
    const verified = verifyTicket(h.ticketKey, ticket, h.clock.now());
    assert.ok(verified.ok);
    const held = point();
    const enqueued = point();
    const transaction = h.database.db.transaction(async (tx) => {
        const written = await enqueueMaskedIngest(tx, {
            jobId: `job_${randomBytes(16).toString('hex')}`, projectId: project, clusterId: 'default', memoryId: randomBytes(16).toString('hex').replace(/^./, '1'),
            actor: { kind: 'subject', subject, logoutOrder: verified.ticket.lo }, idempotencyKeyDigest: digest(key), projectIncarnationId: verified.ticket.inc,
            request: { source: { type: 'text' } }, sealed: sealedFor([]), at: new Date(h.clock.now()), page: null, item: null, erasureMark: verified.ticket.em,
            registryGeneration: verified.ticket.rg, receiptTicket: verified.ticket.rt, writing: { speaker: 'person', source: 'document', host: verified.ticket.hc },
        });
        enqueued.end();
        await held.opened;
        return written;
    });
    await Promise.race([enqueued.ended, transaction.then(() => { throw new Error('the enqueue ended before it was held'); })]);
    return { transaction, order: verified.ticket.lo, release: () => held.open() };
}

const epochOf = async (h: Harness, subject: string): Promise<number> =>
    Number((await h.scratch.sql`SELECT epoch::text FROM core.logout_epochs WHERE subject = ${subject}`)[0]?.epoch ?? -1);

test('the subject\'s lock, a kill first: an enqueue waits for a logout everywhere on the subject\'s lock, and then reads on the epoch\'s row the epoch the kill raised -- nothing written', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'kill holds the lock');
    const key = `TEST-epoch-key-${made}`;
    const admitted = await admit(h, project, child, key);
    assert.equal(admitted.status, 200);
    const stopped = stoppingKill(new PostgresSessionStore(h.database.db), 'closeFamilies');
    const killed = createSubjectSessions({ store: stopped.store, terminator: h.idp.terminator, now: h.clock.now }).revokeSubject(subject);
    await stopped.arrived;
    const enqueued = enqueue(h, project, (admitted.body as { ticket: string }).ticket);
    assert.deepEqual(await meeting(t, h, enqueued), ['waited', 'advisory'], 'the enqueue waits for the kill on the subject\'s lock');
    stopped.release();
    await killed;
    assert.deepEqual([(await enqueued).status, h.answered.at(-1)?.outcome?.reason, await jobsOf(h, subject)], [401, 'begun_before_kill', 0]);
});

test('the subject\'s lock, an enqueue first: a logout everywhere waits for an enqueue that holds the subject\'s lock, shared, and its epoch\'s row until it commits -- its job written before the kill, the epoch raised after it', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'enqueue holds the lock');
    const key = `TEST-epoch-key-${made}`;
    const admitted = await admit(h, project, child, key);
    assert.equal(admitted.status, 200);
    const held = await heldEnqueue(h, project, subject, (admitted.body as { ticket: string }).ticket, key);
    const killed = createSubjectSessions({ store: new PostgresSessionStore(h.database.db), terminator: h.idp.terminator, now: h.clock.now }).revokeSubject(subject);
    assert.deepEqual(await meeting(t, h, killed), ['waited', 'advisory'], 'the kill waits for the enqueue on the subject\'s lock');
    held.release();
    assert.ok((await held.transaction).ok, 'the enqueue, first, wrote its job');
    await killed;
    assert.equal(await jobsOf(h, subject), 1, 'a write before the kill');
    assert.ok(await epochOf(h, subject) > held.order, 'the kill raised the epoch past the ticket\'s order once the enqueue committed');
});

test('an enqueue that waits on the Space\'s row holds the subject\'s lock: a logout everywhere waits for it, and its job is written before the kill -- never a kill committed while it waits', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'waits on the space');
    const key = `TEST-epoch-key-${made}`;
    const admitted = await admit(h, project, child, key);
    assert.equal(admitted.status, 200);
    const order = verifyTicket(h.ticketKey, (admitted.body as { ticket: string }).ticket, h.clock.now());
    assert.ok(order.ok);
    // A rotation's lock on the Space's row, held: the enqueue's statement, the subject's lock taken, waits on it (FOR SHARE).
    const held = point();
    const locked = point();
    const rotation = h.scratch.sql.begin(async (sql) => {
        await sql`SELECT 1 FROM core.clusters WHERE project_id = ${project} AND cluster_id = 'default' FOR UPDATE`;
        locked.end();
        await held.opened;
    });
    await locked.ended;
    const enqueued = enqueue(h, project, (admitted.body as { ticket: string }).ticket);
    const onTheSpace = await met(t, h, enqueued);
    assert.deepEqual([onTheSpace.outcome, ON_A_ROW.includes(onTheSpace.event ?? '')], ['waited', true], 'the enqueue waits on the Space\'s row');
    const killed = createSubjectSessions({ store: new PostgresSessionStore(h.database.db), terminator: h.idp.terminator, now: h.clock.now }).revokeSubject(subject);
    assert.deepEqual(await meeting(t, h, killed, new Set([onTheSpace.pid ?? -1])), ['waited', 'advisory'], 'the kill waits for the enqueue on the subject\'s lock');
    held.open();
    await rotation;
    await killed;
    assert.deepEqual([(await enqueued).status, await jobsOf(h, subject)], [202, 1], 'the enqueue held the lock: its job written before the kill');
    assert.ok(await epochOf(h, subject) > order.ticket.lo, 'the kill raised the epoch past the ticket\'s order once the enqueue committed');
});

// @lesson: a kill takes the logout clock's row once its own waits are over, and an enqueue waits on the subject's lock, in line. A kill
// that took the clock's row and then waited for an enqueue of its subject holding the epoch's row would keep every kill of every other
// subject behind that enqueue; and an enqueue coming after the waiting kill would take the row FOR SHARE ahead of it, so that a run of
// them would keep the kill waiting up to its statement's bound.

test('a kill of another subject waits for none of it: while a logout everywhere waits for an enqueue of its subject in flight, the logout everywhere of another subject finishes', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'kill of another');
    const key = `TEST-epoch-key-${made}`;
    const admitted = await admit(h, project, child, key);
    assert.equal(admitted.status, 200);
    const other = `TEST-other-${made}`;
    await h.signIn(other);
    const held = await heldEnqueue(h, project, subject, (admitted.body as { ticket: string }).ticket, key);
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(h.database.db), terminator: h.idp.terminator, now: h.clock.now });
    const killed = subjects.revokeSubject(subject);
    const waiting = await met(t, h, killed);
    assert.equal(waiting.outcome, 'waited', 'the kill of the subject waits for its enqueue in flight');
    const killedOther = subjects.revokeSubject(other);
    assert.equal((await met(t, h, killedOther, new Set([waiting.pid ?? -1]))).outcome, 'finished', 'the kill of another subject waits behind nothing of the first');
    assert.equal((await killedOther).revoked, 1, 'the other subject\'s session revoked');
    held.release();
    assert.ok((await held.transaction).ok);
    await killed;
    assert.equal(await jobsOf(h, subject), 1, 'the enqueue in flight wrote its job, before the kill');
    assert.ok(await epochOf(h, subject) > held.order, 'and the kill raised the epoch once it committed');
});

test('an enqueue that comes after a kill waiting for one in flight waits behind that kill, and then reads the epoch it raised -- refused, nothing written', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'enqueue after a waiting kill');
    const key = `TEST-epoch-key-${made}`;
    const first = await admit(h, project, child, key);
    const second = await admit(h, project, child, `${key}-second`);
    assert.deepEqual([first.status, second.status], [200, 200]);
    const held = await heldEnqueue(h, project, subject, (first.body as { ticket: string }).ticket, key);
    const killed = createSubjectSessions({ store: new PostgresSessionStore(h.database.db), terminator: h.idp.terminator, now: h.clock.now }).revokeSubject(subject);
    const waiting = await met(t, h, killed);
    assert.equal(waiting.outcome, 'waited', 'the kill waits for the enqueue in flight');
    const later = enqueue(h, project, (second.body as { ticket: string }).ticket);
    assert.deepEqual(await meeting(t, h, later, new Set([waiting.pid ?? -1])), ['waited', 'advisory'], 'the later enqueue waits behind the kill, on the subject\'s lock');
    held.release();
    assert.ok((await held.transaction).ok, 'the enqueue in flight wrote its job, before the kill');
    await killed;
    const reply = await later;
    assert.deepEqual([reply.status, h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.outcome?.reason, await jobsOf(h, subject)], [401, 'begun_before_kill', 1],
        'the later enqueue reads the epoch the kill raised: nothing of it written');
});

// @lesson: the enqueue's lock is shared, which its statement's text alone would hold without this lesson: an exclusive one passes every
// other behaviour the suites hold. Two enqueues of one subject in flight at once: the second waits for none of the first, as a mint waits
// for none of another.

test('two enqueues of one subject in flight at once: the second runs while the first holds the subject\'s lock and its epoch\'s row, waiting for none of it -- the lock shared, as a mint shares it', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'two enqueues at once');
    const key = `TEST-epoch-key-${made}`;
    const first = await admit(h, project, child, key);
    const second = await admit(h, project, child, `${key}-second`);
    assert.deepEqual([first.status, second.status], [200, 200]);
    const held = await heldEnqueue(h, project, subject, (first.body as { ticket: string }).ticket, key);
    const other = enqueue(h, project, (second.body as { ticket: string }).ticket);
    const seen = await met(t, h, other);
    held.release();
    assert.deepEqual([seen.outcome, seen.event], ['finished', null], 'the second enqueue waits for nothing of the first');
    assert.equal((await other).status, 202);
    assert.ok((await held.transaction).ok);
    assert.equal(await jobsOf(h, subject), 2, 'both jobs written');
});

// @lesson: the admission writes the subject's row only where its snapshot holds no row of the subject: written ON CONFLICT DO NOTHING at
// every call, its conflict's check would wait for a kill in flight that had updated the row.

test('the admission of a subject that has its epoch\'s row waits for no kill: beside a logout everywhere held past its raise, it answers on its own snapshot, and its ticket is refused once the kill commits', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'admission beside a kill');
    const key = `TEST-epoch-key-${made}`;
    assert.equal((await admit(h, project, child, key)).status, 200, 'the first admission writes the row');
    const stopped = stoppingKill(new PostgresSessionStore(h.database.db), 'closeFamilies');
    const killed = createSubjectSessions({ store: stopped.store, terminator: h.idp.terminator, now: h.clock.now }).revokeSubject(subject);
    await stopped.arrived;
    const again = admit(h, project, child, `${key}-again`);
    assert.equal((await met(t, h, again)).outcome, 'finished', 'the admission waits for no kill');
    const answered = await again;
    assert.equal(answered.status, 200, 'admitted on its snapshot, from before the kill\'s commit');
    stopped.release();
    await killed;
    const enqueued = await enqueue(h, project, (answered.body as { ticket: string }).ticket);
    assert.deepEqual([enqueued.status, h.answered.at(-1)?.outcome?.reason, await jobsOf(h, subject)], [401, 'begun_before_kill', 0], 'its ticket refused by the epoch');
});

// @lesson: the admission's row of 0 is written ON CONFLICT DO NOTHING where the statement's snapshot holds none, a clause the statement's
// form alone would hold without this lesson. A first admission whose snapshot holds no row can meet another first admission's row,
// written and not committed: it waits for it, and then writes nothing over it.

test('two first admissions of one subject in flight at once: the second waits for the first\'s row of 0, then writes nothing over it -- both admitted, one row', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'two first admissions');
    const key = `TEST-epoch-key-${made}`;
    // The first admission's statement, in a transaction the suite holds open past it: its row of 0 written, not committed.
    const written = point();
    const held = point();
    t.after(() => held.open());
    const first = h.database.db.transaction(async (tx) => {
        const facts = await readEdgeAdmission(tx, { projectId: project, clusterId: 'default' }, { tokenHash: bearerSecretHash(child), audience: 'edge-rest', at: h.clock.now() }, digest(key));
        assert.notEqual(facts.credential, null, 'the first admitted');
        written.end();
        await held.opened;
    });
    await written.ended;
    const second = admit(h, project, child, `${key}-second`);
    assert.deepEqual(await meeting(t, h, second), ['waited', 'transactionid'], 'the second waits for the first\'s row');
    held.open();
    await first;
    assert.equal((await second).status, 200, 'the second admitted, nothing written over the row');
    const epochs = await h.scratch.sql<Array<{ epoch: string }>>`SELECT epoch::text FROM core.logout_epochs WHERE subject = ${subject}`;
    assert.deepEqual(epochs.map((row) => row.epoch), ['0'], 'one row, of 0');
});

test('a subject with no epoch\'s row -- its row gone since its admission, as an erasure takes it --: its enqueue is refused, the row the enqueue locks never written by it', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const { project, subject, child } = await memberWithChild(h, 'no row');
    const key = `TEST-epoch-key-${made}`;
    const admitted = await admit(h, project, child, key);
    assert.equal(admitted.status, 200);
    const [before] = await h.scratch.sql`SELECT count(*)::int AS n FROM core.logout_epochs WHERE subject = ${subject}`;
    assert.equal(before.n, 1, 'the admission wrote the subject\'s row');
    await h.scratch.sql`DELETE FROM core.logout_epochs WHERE subject = ${subject}`;
    const enqueued = await enqueue(h, project, (admitted.body as { ticket: string }).ticket);
    assert.deepEqual([enqueued.status, h.answered.at(-1)?.outcome?.reason, await jobsOf(h, subject)], [401, 'begun_before_kill', 0]);
    const [after] = await h.scratch.sql`SELECT count(*)::int AS n FROM core.logout_epochs WHERE subject = ${subject}`;
    assert.equal(after.n, 0, 'the enqueue writes no row');
    // The control: an admission again writes the row, and its ticket is enqueued.
    const again = await admit(h, project, child, `${key}-again`);
    assert.equal((await enqueue(h, project, (again.body as { ticket: string }).ticket)).status, 202);
});

test('a kill on a replica whose clock disagrees by minutes: an ingest admitted before it is refused, one admitted after it on a new sign-in is enqueued -- the verdicts of no clock', { timeout: 60_000 }, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    for (const skew of [-10 * MINUTE, 10 * MINUTE]) {
        const { project, subject, child } = await memberWithChild(h, `clock ${skew}`);
        const key = `TEST-epoch-key-${made}`;
        const admitted = await admit(h, project, child, key);
        await kill(h, 'the logout everywhere', subject, () => h.clock.now() + skew);
        const refused = await enqueue(h, project, (admitted.body as { ticket: string }).ticket);
        assert.deepEqual([refused.status, h.answered.at(-1)?.outcome?.reason], [401, 'begun_before_kill'], `the kill ${skew / MINUTE} min off`);
        const { child: again } = await childOf(h, subject);
        const readmitted = await admit(h, project, again, `${key}-again`);
        assert.equal((await enqueue(h, project, (readmitted.body as { ticket: string }).ticket)).status, 202, `the kill ${skew / MINUTE} min off: after it`);
    }
});
