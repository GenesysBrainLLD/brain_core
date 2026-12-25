// A tool's reply read in clear, held between its two reads (services/core/src/http/toolRoute.ts): once the tool's statements read its rows and
// before the one statement that reads them again, which writes the audit's line: a lesson changes a row there.

import type { TestContext } from 'node:test';
import { reachedBy } from '../../../services/core/src/repositories/testing/stageWorld.ts';
import { heldWaitsReach } from '../../../services/core/src/repositories/testing/waits.ts';
import type { SealedWorld } from './world.ts';

/** What `reading` answers, `meanwhile` run between its two reads: the second held behind the audit's table until it has. */
export async function betweenItsReads<T>(t: TestContext, world: SealedWorld, reading: () => Promise<T>, meanwhile: () => Promise<unknown>): Promise<T> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const barrier = world.h.scratch.sql.begin(async (tx) => {
        await tx`LOCK TABLE core.audit_logs IN SHARE MODE`;
        taken();
        await released;
    });
    await reachedBy(held, barrier, 'the barrier on the audit\'s table');
    const asked = reading();
    try {
        await heldWaitsReach(t, world.h.scratch.sql, world.h.scratch.name, 1, 'its second statement, behind the audit\'s table', asked);
        await meanwhile();
    } finally {
        release();
    }
    await barrier;
    return await asked;
}
