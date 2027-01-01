// The waits of a world's worker (testing/worker.ts) on what a loaded machine makes of them. Its settle, on a version's stages ending, and told,
// while it reads the steps after it has read the stages: every ending told is one the settle saw, so it ends once the stages have, and waits for
// none that will never come, a brief that waits for the next page or that the next page ended among them. And its wait for the runners' rest, on a runner that never rests: it ends with the test's time and says why; with
// two workers of one world waiting at once, each at its own mark; where the runners rest it is held by the two worlds' lives (twoWorlds.test.ts).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { IDENTITY_STEPS_CHANNEL } from '../../services/core/src/repositories/stepAsks.ts';
import { askStep } from '../../services/core/src/repositories/testing/stepAsk.ts';
import { MARKS } from './testing/worker.ts';
import { PROJECT, sealedWorld } from './testing/world.ts';
import { within } from '../tests/testing/within.ts';

test('the stages of a version told while the settle reads the steps are endings it saw: the settle ends once they have', { timeout: 60_000 }, async (t) => {
    const w = await sealedWorld(t);
    const session = await w.signIn();
    const worker = await w.worker(t);
    const scratch = w.h.scratch as unknown as { sql: typeof w.h.scratch.sql };
    const sql = scratch.sql;
    const pause = () => new Promise((resolve) => setTimeout(resolve, 20));
    let open = 0;
    let held = false;
    // The settle's first read of the steps held until every stage has ended and been told, the stages it read before still open.
    scratch.sql = new Proxy(sql, {
        apply(target, self, args) {
            const strings = args[0] as unknown;
            if (held || !Array.isArray(strings) || !strings.join('').includes('FROM core.identity_steps')) return Reflect.apply(target, self, args);
            held = true;
            return (async () => {
                const stages = () => sql<Array<{ job_id: string; open: boolean }>>`SELECT job_id, state IN ('queued', 'running') AS open FROM core.ingest_jobs WHERE kind = 'stage'`;
                open = (await stages()).filter((s) => s.open).length;
                for (;;) {
                    const now = await stages();
                    const told = new Set(worker.endings.map((e) => e.jobId));
                    if (now.length > 0 && now.every((s) => !s.open && told.has(s.job_id))) break;
                    await pause();
                }
                return Reflect.apply(target, self, args) as unknown;
            })();
        },
    });
    assert.equal((await w.ingest(session, 'TEST Mara Quill signed the lease.')).status, 202);
    const outcome = await within(worker.settled().then(() => 'settled'), 15_000, 'waiting');
    assert.ok(held && open > 0, 'the control: the settle read the steps while stages it had read were still open');
    assert.equal(outcome, 'settled', 'the settle waits for no ending more than its stages were told');
});

// @lesson -- red with a settle that waits for a worker to tell each stage's end (testing/worker.ts): a brief ended by the next page's first stage is told by none.
test('@lesson the brief of a page that others follow is none the settle waits for: not while it waits for them, nor once the next page\'s first stage has ended it', { timeout: 60_000 }, async (t) => {
    const w = await sealedWorld(t);
    const session = await w.signIn();
    const worker = await w.worker(t);
    const page = (n: number) => ({ provenance: { sourceDoc: 'pdf_5e771ed05e771ed0', pageNumber: String(n), docType: 'pdf' } });
    const briefs = async () => (await w.h.scratch.sql<Array<{ state: string }>>`SELECT state FROM core.ingest_jobs WHERE stage = 2 ORDER BY document_version`).map(({ state }) => state);
    for (const [n, said, left] of [[1, { pagesFollow: 'true' }, ['queued']], [2, {}, ['succeeded', 'succeeded']]] as const) {
        assert.equal((await w.ingest(session, `TEST page ${n}.`, { ...page(n), ...said })).status, 202);
        assert.equal(await within(worker.settled().then(() => 'settled'), 15_000, 'waiting'), 'settled', `after page ${n}`);
        assert.deepEqual(await briefs(), left);
    }
});

// @lesson -- red with a wait for the runners' rest that outlives its test (testing/worker.ts, atRest): a call that never ends held the file's process.
test('@lesson a wait for the runners\' rest whose test\'s time is over ends, naming what they have in flight', { timeout: 60_000 }, async (t) => {
    const w = await sealedWorld(t);
    const time = new AbortController();
    const worker = await w.worker({ signal: time.signal } as TestContext);
    await worker.atRest();
    let [reached, open] = [() => {}, () => {}];
    const called = new Promise<void>((resolve) => { reached = resolve; });
    const answered = new Promise<void>((resolve) => { open = resolve; });
    w.hooks.beforeStage = () => { reached(); return answered; };
    await askStep(w.h.scratch.db, PROJECT, w.h.clock.now());
    await called;
    const resting = worker.atRest().then(() => 'at rest', (error: unknown) => String(error));
    time.abort();
    const outcome = await within(resting, 5_000, 'waiting');
    open();
    assert.match(String(outcome), /ran out of time waiting for its runners to rest: \{"statements":0,"calls":1,"jobs":0\} in flight/);
});

// @lesson -- red with a mark that is not its worker's own (testing/worker.ts, atRest): two workers of one world numbering theirs alike, the first's
// mark ends the second's wait before a notice committed before the second's own mark is handed to its runners.
test('@lesson two workers of one world waiting for their runners\' rest at once: each wait ends at its own mark alone, a notice committed between the first\'s mark and the second\'s handed to the second\'s runners first', { timeout: 60_000 }, async (t) => {
    const w = await sealedWorld(t);
    // The notices of the world's one connection held, once `holding`, each listener's apart and in the order they came.
    const scratch = w.h.scratch as unknown as { sql: typeof w.h.scratch.sql };
    const sql = scratch.sql;
    const held: Array<{ readonly channel: string; readonly payload: string; readonly hand: () => void }> = [];
    const waiting: Array<() => void> = [];
    let holding = false;
    scratch.sql = new Proxy(sql, {
        get: (target, name) => (name !== 'listen' ? Reflect.get(target, name) as unknown
            : (channel: string, notified: (payload: string) => void, listening?: () => void) => target.listen(channel, (payload) => {
                if (!holding) return notified(payload);
                held.push({ channel, payload, hand: () => notified(payload) });
                for (const resolve of waiting.splice(0)) resolve();
            }, listening)),
    });
    const until = async (holds: () => boolean) => { while (!holds()) await new Promise<void>((resolve) => { waiting.push(resolve); }); };
    const markAfter = (from: number) => held.findIndex((entry, at) => at >= from && entry.channel === MARKS);
    const [first, second] = [await w.worker(t), await w.worker(t)];
    holding = true;
    const firstResting = first.atRest();
    await until(() => markAfter(0) >= 0);
    const between = 'a notice between the marks';
    await sql.notify(IDENTITY_STEPS_CHANNEL, between);
    const notice = () => held.findIndex((entry) => entry.payload === between);
    await until(() => notice() >= 0);
    let rested = false;
    const secondResting = second.atRest().then(() => { rested = true; });
    await until(() => markAfter(notice()) >= 0);
    // What came before the notice handed on, the first's mark among it, and a round trip let pass.
    for (const entry of held.splice(0, notice())) entry.hand();
    await sql`SELECT 1`;
    assert.equal(rested, false, 'the second\'s wait goes on past the first\'s mark, the notice committed before its own not yet handed to its runners');
    holding = false;
    for (const entry of held.splice(0)) entry.hand();
    await Promise.all([firstResting, secondResting]);
    assert.ok(rested, 'the control: the second\'s wait ends once the notice and its own mark are handed on');
});
