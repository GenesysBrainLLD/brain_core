// The core in a process of its own, for tools/sealed/coreHeap.test.ts: the sealed route on the boundary and the worker, on the product's client, the channel to a masker
// that runs elsewhere. It reaches no module of the masker's: what it holds of a key is what the wire brought it, and the suite reads its heap for that. A line of JSON on
// stdin is its order; a line on stdout its answer. TEST material only, handed over stdin and held for the run.

import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { writeHeapSnapshot } from 'node:v8';
import { connectDatabase } from '../../../packages/db/src/index.ts';
import { embeddingDouble } from '../../../services/core/src/embedding/testing/transport.ts';
import { createSealedIngestRoute } from '../../../services/core/src/http/sealedIngestRoute.ts';
import { createRequestListener, startHttpServer } from '../../../services/core/src/http/server.ts';
import { syntheticSurface } from '../../../services/core/src/http/testing/syntheticSurface.ts';
import { stageAnswer } from '../../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { createMaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { PostgresSessionStore } from '../../../services/core/src/repositories/authenticationSessions.ts';
import { createSessionReader } from '../../../services/core/src/session/sessions.ts';
import { createIngestWorker, type JobEnded } from '../../../services/core/src/worker/ingestWorker.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP } from '../../../packages/model-client/src/testing/transport.ts';
import { TEST_CHANGE_OWNERS } from '../../../services/core/src/repositories/testing/changeOwners.ts';

process.env.TZ = 'UTC';

type Start = {
    readonly databaseUrl: string; readonly maskerOrigin: string; readonly tls: { readonly key: string; readonly cert: string; readonly ca: string }; readonly origins: readonly string[];
    readonly ingress: readonly string[]; readonly nowMs: number;
};

/** The positive control: what the suite's scan must find, a key's bytes in the text the wire would bring them in, kept by this process. */
const held = { control: `${'x'.repeat(4_096)}${randomBytes(32).toString('base64url')}` };
(globalThis as { heldForTheControl?: unknown }).heldForTheControl = held;

const say = (message: Record<string, unknown>) => { process.stdout.write(`${JSON.stringify(message)}\n`); };

async function start(order: Start) {
    const database = connectDatabase(order.databaseUrl, { max: 6 });
    let nowMs = order.nowMs;
    const now = () => nowMs;
    const channel = createMaskerChannel({ origin: order.maskerOrigin, tls: order.tls });
    const reader = createSessionReader({ store: new PostgresSessionStore(database.db), now });
    const surface = syntheticSurface([{ operationId: 'ingestMemory', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/memories', parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }] }]);
    const server = await startHttpServer(createRequestListener({
        plane: 'core', surface, handlers: { ingestMemory: createSealedIngestRoute({ database, reader, masker: channel, origins: order.origins, ingress: new Set(order.ingress), now }) },
    }), { port: 0 });
    const endings: JobEnded[] = [];
    // A write's version's later stages answered as the core's suites answer them: a brief, the schema step, a record (stageAnswers.ts).
    const transport = providerDouble((sent) => stageAnswer(sent.caller));
    const worker = createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        database, masker: channel, models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' }, now,
        timer: () => () => {}, onEnded: (ended) => { endings.push(ended); say({ event: 'ended', state: ended.state, jobs: endings.length }); },
    });
    await worker.start();
    say({ event: 'ready', url: server.url, control: held.control });
    return {
        advance: (ms: number) => { nowMs += ms; },
        close: async () => {
            await worker.close({ drainMs: 1 }).catch(() => {});
            await server.close();
            await database.close();
        },
    };
}

let running: Awaited<ReturnType<typeof start>> | undefined;
for await (const line of createInterface({ input: process.stdin })) {
    const order = JSON.parse(line) as { readonly order: string } & Record<string, unknown>;
    if (order.order === 'start') running = await start(order as unknown as Start);
    if (order.order === 'advance') { running?.advance(order.ms as number); say({ event: 'advanced' }); }
    if (order.order === 'snapshot') {
        (globalThis as { gc?: () => void }).gc?.();
        say({ event: 'snapshot', path: writeHeapSnapshot(order.path as string) });
    }
    if (order.order === 'end') {
        const closing = running?.close();
        // The worker's drain is on a timer this process does not fire: the end is the suite's.
        void closing;
        process.exit(0);
    }
}
