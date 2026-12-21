// A person's erasure in a world of the identity step's suites (tools/sealed/testing/world.ts), confirmed by the project's owner, its runner
// on the world's own masker or on the maskers a lesson puts behind it, to pass when the suite says. It writes the owner's session: the suites alone hold it.

import type { TestContext } from 'node:test';
import type { DatabaseHandle } from '../../../packages/db/src/index.ts';
import { confirmErasure, readErasureProposal } from '../../../services/core/src/repositories/personErasures.ts';
import { sessionProof } from '../../../services/core/src/repositories/testing/classesWorld.ts';
import { aheadOf } from '../../../services/core/src/repositories/testing/held.ts';
import { passedUntil } from '../../../services/core/src/repositories/testing/stageWorld.ts';
import { createErasureRunner, type ErasureRunner, type ErasureRunnerOptions } from '../../../services/core/src/worker/erasureRunner.ts';
import { NEVER_FIRED } from './worker.ts';
import { PROJECT, type SealedWorld } from './world.ts';
import { TEST_CHANGE_OWNERS } from '../../../services/core/src/repositories/testing/changeOwners.ts';

const ERASURE = `era_${'e'.repeat(32)}`;

/**
 * The erasure of what `account` wrote, confirmed by the project's owner, and its runner on the world's masker, closed with the lesson: a pass of it, and
 * the world's clock moved to when the record says its next one is due, past every request begun before the first.
 */
export async function accountErasure(t: TestContext, w: SealedWorld, account: string): Promise<{ readonly runner: ErasureRunner; nextDue(): Promise<void>; finished(): Promise<boolean> }> {
    const proof = await sessionProof(w.h.scratch, 'owner', 'admin', w.h.clock.now());
    await confirmErasure(w.h.database.db, proof, {
        projectId: PROJECT, erasureId: ERASURE, identity: null, account, at: w.h.clock.now(), operation: { keyDigest: 'e'.repeat(64), fingerprint: 'f'.repeat(64) },
    }, TEST_CHANGE_OWNERS);
    const runner = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: w.h.database, masker: w.channel, now: () => w.h.clock.now() });
    t.after(() => runner.close());
    const record = async () => (await w.h.scratch.sql<Array<{ due: Date; finished: boolean }>>`SELECT available_at AS due, finished_at IS NOT NULL AS finished FROM core.person_erasures WHERE erasure_id = ${ERASURE}`)[0]!;
    return { runner, nextDue: async () => { w.h.clock.advance(Math.max(0, (await record()).due.getTime() - w.h.clock.now())); }, finished: async () => (await record()).finished };
}

/**
 * The erasure of `ids`, the first the one asked of, confirmed by the project's owner at the generation its proposal reads, and its runner on `masker`,
 * the world's unless given, closed with the lesson, `between` run between its stores' step and her identities', `advance` what moves the world's clock,
 * `callMs` its calls' bound past a lesson's hold of one: the proposal's candidates, her administrators' links, the step's and every id, to hold.
 */
export async function confirmedErasure(t: TestContext, w: SealedWorld, ids: readonly string[], {
    between = async () => {}, advance = async (ms) => { w.h.clock.advance(ms); }, callMs, masker = w.channel,
}: {
    readonly between?: () => Promise<void>; readonly advance?: (ms: number) => Promise<void>; readonly callMs?: number; readonly masker?: ErasureRunnerOptions['masker'];
} = {}): Promise<{
    readonly runner: ErasureRunner; readonly candidates: readonly string[]; readonly linked: readonly string[]; readonly proposed: readonly string[];
    /** How many of its passes so far were put off. */
    readonly putOff: () => number;
    /** One pass of its runner as the worker makes it, whatever the erasure comes to: for a lesson that reads where it stopped. */
    readonly once: () => Promise<number>;
}> {
    const proof = await sessionProof(w.h.scratch, 'owner', 'admin', w.h.clock.now());
    const proposal = await readErasureProposal(w.h.database.db, proof, PROJECT, ids[0]!);
    await confirmErasure(w.h.database.db, proof, {
        projectId: PROJECT, erasureId: ERASURE, identity: ids[0]!, generation: proposal.generation, identities: ids, at: w.h.clock.now(),
        operation: { keyDigest: 'e'.repeat(64), fingerprint: 'f'.repeat(64) },
    }, TEST_CHANGE_OWNERS);
    // Its third transaction her identities': the first reads ahead of the erasure, the second is its stores' step's.
    const runner = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: aheadOf(w.h.database.db, 3, between) } as DatabaseHandle, masker, now: () => w.h.clock.now(), timer: NEVER_FIRED,
        ...(callMs === undefined ? {} : { callMs }) });
    t.after(() => runner.close());
    // Her erasure passed until it ends, put off at its step of the Spaces alone until the upkeep its stores' step asked is served, which nothing
    // of the world's serves but passedUntil: passed again once it is, the world's clock moved to the retry its record keeps, which a stopped clock
    // never reaches; each put-off one take more of the one erasure.
    let putOffs = 0;
    const pass = async (): Promise<number> => {
        const clock = { at: w.h.clock.now() };
        const { taken, putOff } = await passedUntil(t, w.h.scratch, PROJECT, [ERASURE], async () => {
            await advance(clock.at - w.h.clock.now());
            return runner.pass();
        }, clock);
        putOffs += putOff;
        return taken - putOff;
    };
    const of = (relation: string) => proposal.candidates.filter((c) => c.relation === relation).map((c) => c.id);
    return {
        runner: { ...runner, pass }, candidates: of('class'), linked: of('step'), proposed: proposal.candidates.map((c) => c.id), putOff: () => putOffs, once: () => runner.pass(),
    };
}
