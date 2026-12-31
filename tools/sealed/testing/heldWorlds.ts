// The life of a world whose runners are woken again and again beside the borders the two worlds' comparison draws (twoWorlds.ts): the opening and
// the closing of a phase, a move of the clock, the end of a page's writing. Where it `holds`, what each wake leads to is held at a place of its
// own -- an answer of the server's on the wire, or one its client has heard and the runner has not, a notice, an answer of the masker's, a stage's
// vectors --, as a machine late with it holds it; else nothing is. It is let go once the border is crossed, or once the border has waited for the
// runners longer than any pass lasts: after a border that does not wait for them, before one that does.

import type { TestContext } from 'node:test';
import { connectDatabase } from '../../../packages/db/src/index.ts';
import { MASKER_PATHS } from '../../../packages/masker-wire/src/index.ts';
import { INGEST_JOBS_CHANNEL } from '../../../services/core/src/repositories/ingestJobs.ts';
import { IDENTITY_STEPS_CHANNEL } from '../../../services/core/src/repositories/stepAsks.ts';
import { answersHeld } from '../../../services/core/src/repositories/testing/held.ts';
import { askStep } from '../../../services/core/src/repositories/testing/stepAsk.ts';
import { nerDouble } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import { clockMoved, namesOf, pageOf, phaseOf, seeded, surnameJudge, worldsEmbeddings, worldsRandom, worldsVector, worldsWorker, writtenPage, type Phase, type Reading, type World } from './twoWorlds.ts';
import type { WorldWorker } from './worker.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './world.ts';

/** The runners' statements by a text of each: the identity runner's claim, its read of the next instant and the last of a slice's write; the ingest's worker's claim and its read. */
export const CLAIM = 'UPDATE core.identity_steps s\nSET lease_id';
const REARM = 'SELECT pg_catalog.min(GREATEST(s.available_at';
const PUT_BACK = 'SET lease_id = NULL, lease_expires_at = NULL, available_at';
const JOBS_CLAIM = 'with "turn" as (WITH RECURSIVE after_it(project_id, n)';
const JOBS_REARM = '(select "available_at", false as "lease" from "core"."ingest_jobs"';

/** How many round trips of the harness's own to the server outlast what follows a pass's last read, and a border's wait for runners at rest. */
const TRIPS = 20;

const SEALED: Reading = { machineTimed: false };

/** What wakes a runner, and what lets what it led to go. */
type Wake = () => Promise<unknown> | void;
type LetGo = () => Promise<unknown> | void;

/**
 * A worker of `world`'s whose waits for its runners are seen as they are asked and end, for the borders to be crossed by; and a border `crossed`
 * while a place is held, let go once it is past, or once one of those waits has lasted TRIPS round trips.
 */
export function bordersOf({ h }: Pick<SealedWorld, 'h'>, worker: WorldWorker) {
    let waits = 0;
    const seen = <T>(wait: () => Promise<T>) => (): Promise<T> => {
        waits += 1;
        return wait().finally(() => { waits -= 1; });
    };
    return {
        watched: { ...worker, settled: seen(worker.settled), atRest: seen(worker.atRest) },
        crossed: async <T>(border: () => Promise<T>, letGo: LetGo): Promise<T> => {
            let over = false;
            const crossing = border().finally(() => { over = true; });
            for (let waited = 0; !over && waited < TRIPS; waited = waits > 0 ? waited + 1 : 0) await h.scratch.sql`SELECT 1`;
            await letGo();
            return crossing;
        },
    };
}

/** A place a double passes: through, but where the life has it `held`, its next pass waiting there, `reached`, until `open`. */
function place() {
    let next: { readonly told: () => void; readonly opened: Promise<void> } | null = null;
    return {
        held: () => {
            let [open, told] = [() => {}, () => {}];
            const opened = new Promise<void>((resolve) => { open = resolve; });
            const reached = new Promise<void>((resolve) => { told = resolve; });
            next = { told, opened };
            return { reached, open };
        },
        passed: async () => {
            const held = next;
            next = null;
            held?.told();
            await held?.opened;
        },
    };
}

/**
 * The notices of `world` held, once its worker has started, from a call of what this returns to its `letGo`, then handed on in the order they came,
 * as the one connection that brings them would (worker.ts); `first` once one is held.
 */
function lateNotices(world: SealedWorld) {
    const scratch = world.h.scratch as unknown as { sql: SealedWorld['h']['scratch']['sql'] };
    let [late, told]: [Array<() => void> | null, () => void] = [null, () => {}];
    const handed = (hand: () => void) => {
        if (late === null) return hand();
        late.push(hand);
        told();
    };
    scratch.sql = new Proxy(scratch.sql, {
        get: (sql, name) => (name !== 'listen' ? Reflect.get(sql, name) as unknown
            : (channel: string, notified: (payload: string) => void, listening?: () => void) => sql.listen(channel, (payload) => handed(() => notified(payload)), listening)),
    });
    return () => {
        const held: Array<() => void> = late = [];
        const first = new Promise<void>((resolve) => { told = resolve; });
        return { first, letGo: () => { late = null; for (const hand of held) hand(); } };
    };
}

/** What each phase of a life read, by what was held in it and across what; and a phase in which the length of her name moves a runner's clock. */
export type HeldLife = { readonly phases: ReadonlyMap<string, Phase>; readonly movedByAValue: Phase };

export async function heldLife(t: TestContext, w: World, holds: boolean): Promise<HeldLife> {
    return seeded('held worlds', () => lifeOf(t, w, holds));
}

async function lifeOf(t: TestContext, w: World, holds: boolean): Promise<HeldLife> {
    const world = await sealedWorld(t, { ner: nerDouble({ names: namesOf(w) }), judge: surnameJudge(), random: worldsRandom('held worlds'), harnessDurations: true, embed: (masked) => worldsVector(masked), relays: true });
    const session = await world.signIn();
    const noticesHeld = lateNotices(world);
    const [claimHeard, answered, embedding] = [place(), place(), place()];
    world.relays!.masker.answered = async ({ target }) => { if (target === MASKER_PATHS.identityStep) await answered.passed(); };
    const [steps, vectors] = [connectDatabase(world.h.relay!.url, { max: 4 }), worldsEmbeddings()];
    t.after(() => steps.close());
    const worker = await worldsWorker(t, world, {
        stepDatabase: { ...steps, db: answersHeld(steps.db, CLAIM, claimHeard.passed) },
        embeddings: { embeddingModelName: 'text-embedding-3-large', transport: { ...vectors, embeddings: async (...asked) => {
            await embedding.passed();
            return vectors.embeddings(...asked);
        } } },
    });
    const { watched, crossed } = bordersOf(world, worker);
    const { sql, db } = world.h.scratch;
    // The harness's connections opened first, so that no border's wait is a login's.
    await Promise.all(Array.from({ length: sql.options.max }, () => sql`SELECT 1`));

    // What wakes the runners: a page of hers written, a step asked, a channel told with nothing to take.
    let pages = 0;
    const pageWritten = (waiting = watched) => {
        const n = String(pages += 1).padStart(2, '0');
        return writtenPage(world, waiting, async () => {
            const answer = await world.ingest(session, pageOf(w, `signed copy ${n} of`), { memoryId: n.repeat(16), idempotencyKey: `00000000-0000-4000-8000-0000000000${n}` });
            if (answer.status !== 202) throw new Error(JSON.stringify(answer.body));
        }, worker.endings.length + 3);
    };
    const stepAsked = () => askStep(db, PROJECT, world.h.clock.now());
    const told = (channel: string) => () => sql.notify(channel, '');

    /** The runners' work over, by its rows and round trips past a pass's last read: never by the rest the borders wait for, which this life tries. */
    const over = async () => {
        await worker.settled();
        for (let trip = 0; trip < TRIPS; trip++) await sql`SELECT 1`;
    };
    /** Where nothing is held: the pass `wake` leads to over, its last read of the next instant on the server's log. */
    const passed = async (wake: Wake) => {
        const rearms = (statements: readonly string[]) => statements.filter((text) => text.startsWith(REARM) || text.startsWith(JOBS_REARM)).length;
        const before = rearms(world.h.log.statements());
        await wake();
        await world.h.log.until((statements) => rearms(statements) > before);
        await over();
    };
    // How what a wake leads to is held: the answer that holds a text, on the wire; what next passes a place; the runners' notices.
    const onWire = (text: string) => async (wake: Wake): Promise<LetGo> => {
        const held = world.h.relay!.holdNextAnswer(text);
        await wake();
        return held;
    };
    const at = ({ held }: ReturnType<typeof place>) => async (wake: Wake): Promise<LetGo> => {
        const { reached, open } = held();
        const done = wake();
        await reached;
        return () => { open(); return done; };
    };
    const untold = async (wake: Wake): Promise<LetGo> => {
        const { first, letGo } = noticesHeld();
        await wake();
        await first;
        return letGo;
    };
    /** What is held, how, what wakes its runner, and what wakes it again meanwhile. */
    const places: ReadonlyArray<readonly [what: string, hold: (wake: Wake) => Promise<LetGo>, wake: Wake, again?: Wake]> = [
        ['an empty claim\'s answer', onWire(CLAIM), told(IDENTITY_STEPS_CHANNEL), told(IDENTITY_STEPS_CHANNEL)],
        ['the answer of a claim that took a step', onWire(CLAIM), stepAsked],
        ['the answer of a claim its client has heard', at(claimHeard), stepAsked],
        ['the answer of a read of the next instant', onWire(REARM), told(IDENTITY_STEPS_CHANNEL), stepAsked],
        // Its last statement's answer held first, so that the next commit is its own.
        ['the answer of a slice\'s commit', async (wake) => onWire(': commit')(await onWire(PUT_BACK)(wake)), stepAsked],
        ['the masker\'s answer to a slice', at(answered), stepAsked],
        ['a step\'s notice', untold, stepAsked],
        ['the answer of a claim of the ingest\'s worker', onWire(JOBS_CLAIM), told(INGEST_JOBS_CHANNEL)],
        ['a stage\'s vectors', at(embedding), pageWritten],
    ];

    const phases = new Map<string, Phase>();
    const read = async (name: string, phase: Promise<Phase>) => {
        phases.set(name, await phase);
        await over();
    };
    await pageWritten();
    for (const [what, hold, wake, again] of places) {
        const woken = async (): Promise<LetGo> => {
            if (!holds) {
                for (const each of again === undefined ? [wake] : [wake, again]) await passed(each);
                return () => {};
            }
            const letGo = await hold(wake);
            await again?.();
            return letGo;
        };
        const before = await woken();
        const opened = await crossed(() => phaseOf(world, watched, SEALED), before);
        await read(`${what}, held across the opening of a phase`, opened());
        const closing = await phaseOf(world, watched, SEALED);
        await read(`${what}, held across the closing of a phase`, crossed(closing, await woken()));
        const moving = await phaseOf(world, watched, SEALED);
        await crossed(() => clockMoved(world, watched, 1_000), await woken());
        await read(`${what}, held across a move of the clock`, moving());
    }

    // The empty claim that ends a page's step held into the next page's writing, whose first stage asks another: its rearm would read that one due.
    // The first writing reads its rows as settled once the step has written them, as a machine late with that read would.
    const between = await phaseOf(world, worker, SEALED);
    if (holds) {
        const settling = place();
        const { open: stepWritten } = settling.held();
        const first = pageWritten({ ...watched, settled: async () => { await settling.passed(); return watched.settled(); } });
        const lastClaim = await onWire(CLAIM)(await onWire(PUT_BACK)(() => {}));
        stepWritten();
        let second = first;
        await crossed(async () => {
            await first;
            const staged = worker.ended(worker.endings.length + 1);
            second = pageWritten();
            await staged;
        }, lastClaim);
        await second;
    } else {
        await pageWritten();
        await pageWritten();
    }
    await read('the answer of the last claim of a page\'s step, held across the next page\'s first stage', between());

    // The notices of a page's stages held from the first one's vectors until the last one ends: each stage's end alone wakes the worker for the next.
    const apart = await phaseOf(world, worker, SEALED);
    if (holds) {
        const staged = await at(embedding)(pageWritten);
        const { letGo } = noticesHeld();
        const ended = worker.ended(worker.endings.length + 3);
        const written = staged();
        await ended;
        letGo();
        await written;
    } else {
        await pageWritten();
    }
    await read('the notices of a page\'s stages, held until they end', apart());

    const moved = await phaseOf(world, worker, SEALED);
    const other = await worldsWorker(t, world, { now: () => world.h.clock.now() + Buffer.byteLength(w.person) });
    await other.atRest();
    const movedByAValue = await moved();
    // A step due later, which each identity runner's pass arms its timer for.
    await askStep(db, PROJECT, world.h.clock.now() + 60_000);
    await Promise.all([worker.atRest(), other.atRest()]);
    return { phases, movedByAValue };
}
