// The account port's runner (accountRunner.ts) against a live Postgres and a double of the account service on the loopback: a page of changes
// is applied before its cursor is kept, and the next asked from there; a cursor the service knows no more begins the whole state again; a
// round of counts names every live project, and those gone, in pages; a service away, or refusing, changes nothing, writes one line and is
// asked again at its time; one worker is at the port at a time, and one that lost it writes nothing. Each lesson gives the runner its clock.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the suites of the repositories.

import { after, afterEach, before, beforeEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { ACCOUNTS_PAGE, createAccountsClient, type AccountsClient } from '../accounts/client.ts';
import { accountServiceDouble, type Asked, type ServiceDouble } from '../accounts/testing/service.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { WAITS } from '../repositories/testing/stageWorld.ts';
import { ACCOUNT_LEASE_MS, CHANGES_EVERY_MS, COUNTS_AGAIN_MS, COUNTS_EVERY_MS, createAccountRunner } from './accountRunner.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const OWNER = 'TEST-owner';

let s: ScratchDatabase;
let double: ServiceDouble;
before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER}), ('TEST-person'), ('TEST-other')`;
    double = await accountServiceDouble(() => ({ status: 500 }));
});
after(async () => { await double?.close(); await s?.drop(); });
beforeEach(async () => { await s.sql`DELETE FROM core.account_port`; });
afterEach(() => { double.asked.length = 0; double.answer = () => ({ status: 500 }); });

type Line = Readonly<Record<string, unknown>>;
type Project = { readonly project: string; readonly incarnation: string };
const NOTHING = { cursor: 'c-0', more: false, projects: [], people: [] };

/** A runner on a pool of its own, its clock the lesson's to move, its timer never fired, its lines read; `held` comes before each answer to the changes. */
function runner(t: TestContext, { callMs, held }: { readonly callMs?: number; readonly held?: (after: string) => Promise<void> } = {}) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const database = connectDatabase(url.toString(), { max: 2 });
    const clock = { at: T0 };
    const lines: Line[] = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Line); } } });
    const asks = createAccountsClient({ service: double.service, ...(callMs === undefined ? {} : { callMs }) });
    const client: AccountsClient = { ...asks, changes: async (from, signal) => { await held?.(from); return asks.changes(from, signal); } };
    const made = createAccountRunner({ database, client, now: () => clock.at, timer: () => () => {}, logger });
    t.after(async () => { await made.close(); await database.close(); });
    return { runner: made, clock, lines: () => lines.map(({ timestamp, ...line }) => { void timestamp; return line; }) };
}

async function project(): Promise<Project> {
    const id = `prj_${randomUUID().replaceAll('-', '').slice(0, 24)}`;
    const [row] = await s.sql<{ incarnation: string }[]>`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${id}, ${OWNER}, 'TEST') RETURNING incarnation_id AS incarnation`;
    return { project: id, incarnation: row!.incarnation };
}
const statusOf = async ({ project: id }: Project) => (await s.sql<{ status: string }[]>`SELECT status FROM core.projects WHERE project_id = ${id}`)[0]?.status;
const goneOf = async ({ project: id }: Project) => (await s.sql<{ gone: boolean }[]>`SELECT deleted_at IS NOT NULL AS gone FROM core.projects WHERE project_id = ${id}`)[0]?.gone;
const barred = async () => (await s.sql<{ subject: string }[]>`SELECT subject FROM core.authentication_barriers ORDER BY subject`).map((row) => row.subject);
const port = async () => (await s.sql<{ cursor: string; held: boolean; changes: Date; counts: Date; counted: Date | null }[]>`SELECT cursor, lease_id IS NOT NULL AS held,
    changes_due_at AS changes, counts_due_at AS counts, counted_at AS counted FROM core.account_port`)[0];
const isChanges = (asked: Asked) => asked.path.startsWith('/core/v1/changes');
const afterOf = (asked: Asked) => new URL(asked.path, 'http://double').searchParams.get('after');
const cursors = () => double.asked.filter(isChanges).map(afterOf);

test('a page is applied before its cursor is kept and the next is asked from it: standings, projects gone, people barred and cleared, each one\'s last word in the page', WAITS, async (t) => {
    const [a, b, gone, anew] = [await project(), await project(), await project(), await project()];
    const pages: Record<string, unknown> = {
        '': { cursor: 'c-1', more: true, projects: [{ ...b, standing: 'suspended' }, { ...a, standing: 'suspended' }, { ...b, standing: 'active' }, { ...gone, standing: 'gone' }, { ...anew, incarnation: randomUUID(), standing: 'gone' }],
            people: [{ subject: 'TEST-person', state: 'cleared' }, { subject: 'TEST-person', state: 'barred' }, { subject: 'TEST-other', state: 'barred' }] },
        'c-1': { cursor: 'c-2', more: false, projects: [{ ...a, standing: 'active' }], people: [{ subject: 'TEST-other', state: 'cleared' }] },
        'c-2': { ...NOTHING, cursor: 'c-2' },
    };
    const seen: unknown[] = [];
    const w = runner(t, { held: async (from) => {
        if (from === 'c-1') seen.push(await statusOf(a), await statusOf(b), await goneOf(gone), await goneOf(anew), await barred(), (await port())!.cursor);
    } });
    double.answer = (asked) => {
        if (!isChanges(asked)) return { status: 204 };
        const from = afterOf(asked)!;
        return from === 'c-1' && cursors().length === 2 ? { status: 500 } : { status: 200, body: pages[from] };
    };
    await w.runner.pass();
    assert.deepEqual(seen, ['suspended', 'active', true, false, ['TEST-other', 'TEST-person'], 'c-1'], 'the first page whole and its cursor, before the second is asked');
    assert.deepEqual([await statusOf(a), (await port())!.cursor], ['suspended', 'c-1'], 'the second refused');
    w.clock.at += CHANGES_EVERY_MS;
    await w.runner.pass();
    assert.deepEqual([await statusOf(a), await barred(), (await port())!.cursor], ['active', ['TEST-person'], 'c-2']);
    assert.deepEqual(cursors(), ['', 'c-1', 'c-1']);
    const lines = await s.sql`SELECT actor_kind AS kind, actor_id AS id FROM core.deletion_audits WHERE project_ref = ${gone.project}`;
    assert.deepEqual([...lines], [{ kind: 'system', id: 'accounts' }]);
    await w.runner.pass();
    assert.equal(cursors().length, 3, 'nothing asked before its time');
    w.clock.at += CHANGES_EVERY_MS;
    await w.runner.pass();
    assert.deepEqual(cursors().slice(3), ['c-2'], 'asked 30 seconds on');
    await s.sql`DELETE FROM core.authentication_barriers`;
});

test('a page that fails halfway leaves its cursor unkept and is read again whole; the port lost between two people, the second is left to the worker that has it', WAITS, async (t) => {
    const a = await project();
    const w = runner(t);
    // The database's own hand between two pieces: a person's bar refused, then one that gives the port to another worker.
    await s.sql.unsafe(`CREATE FUNCTION core.test_between() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF current_setting('test.between', true) = 'taken' THEN UPDATE core.account_port SET lease_id = gen_random_uuid(); ELSE RAISE EXCEPTION 'TEST refused'; END IF; RETURN NEW; END $$`);
    await s.sql.unsafe("CREATE TRIGGER test_between BEFORE INSERT ON core.authentication_barriers FOR EACH ROW WHEN (NEW.subject = 'TEST-person') EXECUTE FUNCTION core.test_between()");
    t.after(async () => { await s.sql.unsafe('DROP FUNCTION core.test_between() CASCADE'); await s.sql`DELETE FROM core.authentication_barriers`; });
    double.answer = (asked) => (isChanges(asked) ? { status: 200, body: { cursor: 'c-1', more: false, projects: [{ ...a, standing: 'suspended' }], people: [{ subject: 'TEST-person', state: 'barred' }, { subject: 'TEST-other', state: 'barred' }] } } : { status: 204 });
    await assert.rejects(w.runner.pass());
    assert.deepEqual([await statusOf(a), await barred(), (await port())!.cursor, (await port())!.held], ['suspended', [], '', false], 'what came before stands, its cursor does not');
    assert.deepEqual(w.lines().map(({ message, work }) => [message, work]), [['work_pass_failed', 'accounts']]);
    await s.sql.unsafe(`ALTER DATABASE ${s.name} SET test.between = 'taken'`);
    const another = runner(t);
    await another.runner.pass();
    assert.deepEqual([cursors(), await barred(), (await port())!.cursor], [['', ''], ['TEST-person'], ''], 'read again from the same cursor');
});

test('a cursor the service knows no more: the whole state asked at once and its cursor kept; forgotten again in the same pass, asked at the next time', WAITS, async (t) => {
    const a = await project();
    const w = runner(t);
    double.answer = (asked) => (isChanges(asked) ? { status: 200, body: { ...NOTHING, cursor: 'c-old' } } : { status: 204 });
    await w.runner.pass();
    double.answer = (asked) => (afterOf(asked) === '' ? { status: 200, body: { cursor: 'c-new', more: false, projects: [{ ...a, standing: 'suspended' }], people: [] } } : { status: 410, body: { error: { code: 'cursor_unknown' } } });
    w.clock.at += CHANGES_EVERY_MS;
    await w.runner.pass();
    assert.deepEqual([cursors(), (await port())!.cursor, await statusOf(a), w.lines()], [['', 'c-old', ''], 'c-new', 'suspended', []]);
    double.asked.length = 0;
    double.answer = (asked) => (afterOf(asked) === '' ? { status: 200, body: { ...NOTHING, cursor: 'c-1', more: true } } : { status: 410 });
    w.clock.at += CHANGES_EVERY_MS;
    await w.runner.pass();
    assert.deepEqual([cursors(), (await port())!.cursor], [['c-new', '', 'c-1'], ''], 'begun again once a pass');
});

test('a round of counts names every live project and every one gone, in pages, once an hour; one not taken whole is told again whole, sooner', WAITS, async (t) => {
    const gone = await project();
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${gone.project}`;
    await s.sql`INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind) VALUES (${gone.project}, ${gone.incarnation}, 'subject', ${OWNER}, 'project')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) SELECT 'prj_c' || pg_catalog.lpad(n::text, 23, '0'), ${OWNER}, 'TEST' FROM pg_catalog.generate_series(1, ${ACCOUNTS_PAGE}) AS n`;
    t.after(async () => { await s.sql`DELETE FROM core.projects WHERE project_id LIKE 'prj_c0%'`; });
    const w = runner(t);
    type Counts = { readonly at: string; readonly projects: ReadonlyArray<Project & { readonly spaces: number }>; readonly gone: readonly Project[] };
    const posts = () => double.asked.filter((asked) => asked.path === '/core/v1/counts').map((asked) => asked.body as Counts);
    let posted = 0;
    double.answer = (asked) => (isChanges(asked) ? { status: 200, body: NOTHING } : { status: (posted += 1) === 2 ? 503 : 204 });
    await w.runner.pass();
    assert.deepEqual([posts().length, (await port())!.counted, (await port())!.counts], [2, null, new Date(T0 + COUNTS_AGAIN_MS)], 'refused at its second page: no round told');
    double.asked.length = 0;
    w.clock.at += COUNTS_AGAIN_MS;
    await w.runner.pass();
    const live = (await s.sql<{ id: string }[]>`SELECT project_id AS id FROM core.projects WHERE deleted_at IS NULL ORDER BY project_id`).map((row) => row.id);
    const told = posts();
    assert.ok(live.length > ACCOUNTS_PAGE && told.every((page) => page.projects.length <= ACCOUNTS_PAGE && page.at === new Date(w.clock.at).toISOString()));
    assert.deepEqual(told.flatMap((page) => page.projects.map((each) => each.project)), live, 'each live project once');
    assert.ok(told.flatMap((page) => page.gone).some((each) => each.project === gone.project && each.incarnation === gone.incarnation));
    assert.deepEqual([(await port())!.counted, (await port())!.counts], [new Date(w.clock.at), new Date(w.clock.at + COUNTS_EVERY_MS)]);
    double.asked.length = 0;
    w.clock.at += COUNTS_EVERY_MS - 1;
    await w.runner.pass();
    assert.equal(posts().length, 0, 'not before the hour');
    w.clock.at += 1;
    await w.runner.pass();
    assert.ok(posts().length > 0);
});

test('a service away, or refusing, changes nothing: each work writes one line, naming neither its address nor its credential, and is asked again at its time', WAITS, async (t) => {
    const a = await project();
    await s.sql`UPDATE core.projects SET status = 'suspended' WHERE project_id = ${a.project}`;
    const w = runner(t, { callMs: 200 });
    for (const [answer, why] of [['cut', { reason: 'no_answer' }], ['silence', { reason: 'timed_out' }], [{ status: 401 }, { reason: 'another_status', status: 401 }], [{ status: 302, headers: { location: '/' } }, { reason: 'another_status', status: 302 }]] as const) {
        await s.sql`DELETE FROM core.account_port`;
        const before = w.lines().length;
        double.answer = () => answer;
        await w.runner.pass();
        const line = { severity: 'WARNING', message: 'accounts_unanswered' };
        assert.deepEqual(w.lines().slice(before), [{ ...line, call: 'changes', ...why, pauseMs: CHANGES_EVERY_MS }, { ...line, call: 'counts', ...why, pauseMs: COUNTS_AGAIN_MS }]);
        assert.deepEqual(await port(), { cursor: '', held: false, changes: new Date(T0 + CHANGES_EVERY_MS), counts: new Date(T0 + COUNTS_AGAIN_MS), counted: null });
        assert.equal(await statusOf(a), 'suspended');
    }
    assert.ok(!/127\.0\.0\.1|credential/.test(JSON.stringify(w.lines())));
});

test('one worker is at the port at a time: of two passes at once one asks; one that lost its lease meanwhile writes neither a standing, nor a bar, nor its cursor', WAITS, async (t) => {
    const a = await project();
    let taken = false;
    // Another worker's, past the lease's end on that one's clock, while the service answers.
    const one = runner(t, { held: async (from) => {
        if (from === 'c-0') taken = (await s.sql`UPDATE core.account_port SET lease_id = ${randomUUID()}, lease_expires_at = ${new Date(T0 + 2 * ACCOUNT_LEASE_MS)} RETURNING 1`).length === 1;
    } });
    const two = runner(t);
    double.answer = (asked) => (isChanges(asked) ? { status: 200, body: NOTHING } : { status: 204 });
    await Promise.all([one.runner.pass(), two.runner.pass()]);
    assert.deepEqual([cursors(), double.asked.length], [[''], 2], 'the changes once, the counts once');
    one.clock.at = two.clock.at += CHANGES_EVERY_MS;
    double.answer = () => ({ status: 200, body: { cursor: 'c-9', more: false, projects: [{ ...a, standing: 'suspended' }], people: [{ subject: 'TEST-person', state: 'barred' }] } });
    await one.runner.pass();
    assert.ok(taken, 'the control: its lease taken as it asked');
    assert.deepEqual([await statusOf(a), await barred(), (await port())!.cursor, one.lines()], ['active', [], 'c-0', []]);
    const asked = double.asked.length;
    await two.runner.pass();
    assert.equal(double.asked.length, asked, 'held by the other: nothing asked');
});

test('the runner\'s end while the service is silent: the call ended at once, no line, the port let go with its work still due', WAITS, async (t) => {
    const w = runner(t, { callMs: 30_000 });
    let heard!: () => void;
    const asked = new Promise<void>((resolve) => { heard = resolve; });
    double.answer = () => { heard(); return 'silence'; };
    await w.runner.start();
    await asked;
    const from = Date.now();
    await w.runner.close();
    assert.ok(Date.now() - from < 10_000, 'not the call\'s own bound');
    const kept = (await port())!;
    assert.deepEqual([kept.held, kept.changes, w.lines()], [false, new Date(T0), []]);
});

test('a page\'s owner and leavers are followed once, whatever the project\'s standing, a subject no row can hold passed over; the same page read again changes nothing', WAITS, async (t) => {
    const a = await project();
    const w = runner(t);
    const told = { ...a, standing: 'read_only', owner: 'TEST-heir', leavers: [{ subject: OWNER, left_at: '2026-12-01T11:00:00.000001Z' }, { subject: 'TEST\u0000', left_at: '2026-12-01T11:00:00Z' }] };
    double.answer = (asked) => (isChanges(asked) ? { status: 200, body: { cursor: 'c-1', more: false, projects: [told, { ...(told), project: a.project, incarnation: randomUUID() }], people: [] } } : { status: 204 });
    const state = async () => [await statusOf(a), (await s.sql<{ owner: string }[]>`SELECT owner_id AS owner FROM core.projects WHERE project_id = ${a.project}`)[0]?.owner,
        (await s.sql`SELECT 1 FROM core.audit_logs WHERE project_id = ${a.project}`).length, (await port())!.cursor];
    await w.runner.pass();
    assert.deepEqual([await state(), w.lines()], [['read_only', 'TEST-heir', 1, 'c-1'], []]);
    w.clock.at += CHANGES_EVERY_MS;
    await w.runner.pass();
    assert.deepEqual(await state(), ['read_only', 'TEST-heir', 1, 'c-1']);
    double.answer = (asked) => (isChanges(asked) ? { status: 200, body: { cursor: 'c-2', more: false, projects: [{ ...a, standing: 'active', owner: 'TEST\u0000' }], people: [] } } : { status: 204 });
    w.clock.at += CHANGES_EVERY_MS;
    await w.runner.pass();
    assert.deepEqual(await state(), ['active', 'TEST-heir', 1, 'c-2']);
});
