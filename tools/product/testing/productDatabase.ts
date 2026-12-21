// TEST MATERIAL ONLY. The database a lesson turns the product on with, as ./tools/up makes it on a server the suites share: the roles the
// delivered grants create, held beside the other lessons that turn it on, and taken away by the last, the lesson's database dropped. The
// product's lesson (tools/product/up.test.ts) and the final proof's (tools/final-proof/run.test.ts) turn it on so.

import { DELIVERED_ROLES, clusterLock, type ScratchDatabase } from '../../../services/core/src/repositories/testing/scratchDatabase.ts';

/**
 * The lesson's database dropped, and the delivered grants' roles with it: the owner, and the service's under the database's name, so that
 * a Space made in a suite's database beside this is granted to nothing more of it, and the last that holds a grant takes it
 * (scratchDatabase.ts). Another lesson, still there, keeps both -- 2BP01 --; one takes them away at a time, so that the last of two does.
 */
export async function takeDown(scratch: ScratchDatabase): Promise<void> {
    const taken = await clusterLock(`${DELIVERED_ROLES}, taken away`, 'alone');
    await scratch.sql.begin(async (tx) => {
        await tx.unsafe('REASSIGN OWNED BY svc_core_owner TO CURRENT_USER');
        await tx.unsafe('DROP OWNED BY svc_core');
        await tx.unsafe('DROP OWNED BY svc_core_owner');
        await tx.unsafe('DROP ROLE svc_core_owner');
        await tx.unsafe(`ALTER ROLE svc_core RENAME TO "${scratch.name}"`);
    }).catch((error: { readonly code?: string }) => { if (error.code !== '2BP01' && error.code !== '42704') throw error; }).finally(() => scratch.drop());
    await taken();
}
