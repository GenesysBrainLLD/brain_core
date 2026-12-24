// The worker's process, composed from its settings (settings.ts): the ingest's worker (services/core/src/worker/ingestWorker.ts), the
// runner of a person's erasure (erasureRunner.ts), the runner of the identity steps (identityRunner.ts), that of the deletions
// (deletionRunner.ts) and that of their upkeep (upkeepRunner.ts) on a pool, each with a listening of its own, with the client of the models
// and the channel to the masker; and, where the account port is on, its runner (accountRunner.ts), which listens on nothing. It is up once
// all five listen; a database it cannot reach then is its start's failure, the deploy's. ITS END is
// each one's own -- the runners' passes ended, their leases left to the next runner; nothing more claimed, the jobs let run their drain,
// then handed back -- and the pool's close.

import { ModelClient, lineupOf, requestsOf } from '../../../../packages/model-client/src/index.ts';
import { createAccountsClient } from '../accounts/client.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { createMaskerChannel } from '../masker/channel.ts';
import { changeOwnersOf } from '../repositories/changeOwners.ts';
import { createAccountRunner } from '../worker/accountRunner.ts';
import { createDeletionRunner } from '../worker/deletionRunner.ts';
import { createUpkeepRunner } from '../worker/upkeepRunner.ts';
import { createErasureRunner } from '../worker/erasureRunner.ts';
import { createIdentityRunner } from '../worker/identityRunner.ts';
import { INGEST_WORKER_DRAIN_MS, createIngestWorker } from '../worker/ingestWorker.ts';
import { live, type Owned, type Up } from './own.ts';
import { connectMaintenance, connectPool, heldChannel, readWorkerSettings, type CoreSettings } from './settings.ts';

/** How long the worker's jobs run on at its end: its own drain, less what the process takes to end behind it. */
export const WORKER_DRAIN_MS = INGEST_WORKER_DRAIN_MS - 500;

/** The worker on its settings, listening on the queue, or what refused its start, nothing of it left. */
export async function startWorker(settings: CoreSettings, logger: CoreLogger): Promise<Up> {
    const database = connectPool(settings.database);
    const maintenance = connectMaintenance(settings.database);
    try {
        const models = new ModelClient({ settings: settings.models });
        const masker = createMaskerChannel(settings.channel);
        const changeOwners = changeOwnersOf(settings.ownerKey);
        const worker = createIngestWorker({
            database,
            masker,
            models: { transport: models, lineup: lineupOf(settings.models), requests: requestsOf(settings.models) },
            embeddings: { transport: models, embeddingModelName: settings.models.embedding.model },
            changeOwners,
            admitsProjects: settings.accounts !== null,
            logger,
        });
        const erasures = createErasureRunner({ database, masker, changeOwners, logger });
        const identities = createIdentityRunner({ database, masker });
        const deletions = createDeletionRunner({ database, masker, logger });
        const upkeep = createUpkeepRunner({ database, maintenance, logger });
        const accounts = settings.accounts === null ? null : createAccountRunner({ database, client: createAccountsClient({ service: settings.accounts }), logger });
        await worker.start();
        await erasures.start();
        await identities.start();
        await deletions.start();
        await upkeep.start();
        await accounts?.start();
        return {
            async close({ drainMs = WORKER_DRAIN_MS } = {}) {
                // Each runner's end at once: a runner whose pass waits for a connection keeps no other from its own, the jobs' hand-back
                // among them.
                await Promise.all([accounts?.close(), upkeep.close(), deletions.close(), identities.close(), erasures.close(), worker.close({ drainMs })]);
                await database.close();
                await maintenance.close();
            },
        };
    } catch (error) {
        await database.close();
        await maintenance.close();
        throw error;
    }
}

/** The worker's process, to its exit code. */
export const runWorker = (owned: Owned): Promise<number> => live('worker', owned, async () => {
    const settings = readWorkerSettings(owned.environment);
    await heldChannel(settings);
    return startWorker(settings, owned.logger);
});
