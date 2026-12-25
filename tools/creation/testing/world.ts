// The creation of projects and Spaces whole: the core's real boundary on the harness's public listener, the composition's createProject
// and createSpace (services/core/src/http/application.ts), with the harness's real request proofs and refusal checks; the masker's real
// server on mTLS, in this process, with fresh TEST material, minting through the fourth call of the channel the composition is handed
// (packages/masker-wire, keys.mint); and a scratch database with the delivered schema, reached through the relay and the server's
// statement log, which count, hold a COMMIT and lose its answer -- and, for one request's COMMIT of two in flight, an executor of the
// suite's own around each request's client (`loseNextCommit`). The masker minting and the core storing in one suite is neither service's,
// so it lives here (.dependency-cruiser.cjs, core-reaches-no-masker). One clock, the harness's.
//
// TEST MATERIAL ONLY: every key and certificate is made by a call and held in the suite's memory.

import type { TestContext } from 'node:test';
import { createServer } from 'node:net';
import { mintTestAnchor } from '../../../packages/anchor/src/testing/testAnchor.ts';
import type { Database } from '../../../packages/db/src/index.ts';
import { SERVICE_IDENTITY, type KeyMintAnswer, type KeyMintRequest } from '../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../packages/masker-wire/src/testing/certificates.ts';
import type { AccountsClient } from '../../../services/core/src/accounts/client.ts';
import { mintProjectId, mintSpaceId } from '../../../services/core/src/http/creationRoutes.ts';
import { startHarness, type Harness } from '../../../services/core/src/http/testing/harness.ts';
import { MaskerUnavailable, createMaskerChannel, type MaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { DAY_S, manualScheduler, storeOf, testMaterial } from '../../../services/masker/src/custody/testing/material.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import { startMaskerServer, type StartedMasker } from '../../../services/masker/src/server/server.ts';
import { chatDouble } from '../../../services/masker/src/model/testing/chatDouble.ts';

export type CreationWorld = {
    readonly h: Harness;
    readonly masker: StartedMasker;
    /** Every mint the routes asked for, in order, with what the masker answered, or why not. */
    readonly mints: Array<{ readonly asked: KeyMintRequest; readonly answer: KeyMintAnswer | null }>;
    /** A masker no one answers for, while true: the channel to a port nothing listens on, its failure the network's. */
    down: boolean;
    /** The next id a creation mints, when a suite gives one: the route's own otherwise. */
    nextId: (() => string) | null;
    /**
     * A step of the suite's, run once while the masker mints, before it answers, when one is set: what changes between a route's first
     * read and its write -- the masker's call is the time between them.
     */
    whileMinting: (() => Promise<void>) | null;
    /**
     * Arms the next transaction a route opens to lose its COMMIT's answer: committed on the server, the route told its connection closed, as
     * a network that dropped the answer tells it. The relay's loseNextAnswer (heldRelay.ts) loses the next COMMIT's answer whoever sent it;
     * this, the answer of the request that opens its transaction next: of two creations in flight, a suite loses the second's. Resolves once lost.
     */
    loseNextCommit(): Promise<void>;
};

/** A request's client as the composition is handed it: its transactions run as they are, the next one armed answered as a COMMIT whose answer was lost. */
function losing(db: Database, armed: () => (() => void) | null): Database {
    const own = Object.create(db) as Database;
    own.transaction = (async (run: Parameters<Database['transaction']>[0], config?: Parameters<Database['transaction']>[1]) => {
        const lost = armed();
        const done = await db.transaction(run, config);
        if (lost === null) return done;
        lost();
        throw Object.assign(new Error('write CONNECTION_CLOSED: the suite lost the COMMIT\'s answer'), { code: 'CONNECTION_CLOSED' });
    }) as Database['transaction'];
    return own;
}

/** A port of 127.0.0.1 nothing listens on, once the suite's own listener on it has closed. */
export async function closedPort(): Promise<number> {
    const server = createServer();
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => { server.close(() => resolve()); });
    return port;
}

/** The world, its harness's relay losing an answer of the server's when the suite arms it; its installation answers to the account service given, or to none. */
export async function creationWorld(t: TestContext, { accounts }: { readonly accounts?: Pick<AccountsClient, 'askPlace'> } = {}): Promise<CreationWorld> {
    // The channel the composition is handed, its mint the world's: bound to the masker once it runs on the harness's clock.
    let minting: ((asked: KeyMintRequest, signal: AbortSignal, traceId?: string, budgetMs?: number) => Promise<KeyMintAnswer>) | null = null;
    const unavailable = () => Promise.reject(new MaskerUnavailable());
    const channel: MaskerChannel = {
        ingestMask: unavailable, ingestFingerprint: unavailable, epochReseal: unavailable, derivedMask: unavailable, typeMask: unavailable, completion: unavailable, questionMask: unavailable, turnMask: unavailable, turnFingerprint: unavailable,
        compute: unavailable,
        toolMask: unavailable, planCompute: unavailable, replyRender: unavailable, releaseAdmit: unavailable, release: unavailable, erasureKeepPart: unavailable, erasureKeep: unavailable, erasureHandles: unavailable, erasureRewrite: unavailable,
        erasureOthers: unavailable, erasureReseal: unavailable, erasureForget: unavailable, identityStep: unavailable, identityStage: unavailable, identityClasses: unavailable, identityArchives: unavailable, identityUnlinked: unavailable, identityRuntime: unavailable, identityList: unavailable, places: () => null,
        keyMint: (asked, signal, traceId, budgetMs) => (minting === null ? unavailable() : minting(asked, signal, traceId, budgetMs)),
    };
    let nextId: CreationWorld['nextId'] = null;
    let lose: (() => void) | null = null;
    const armed = () => {
        const lost = lose;
        lose = null;
        return lost;
    };
    const h = await startHarness({
        relay: {}, masker: channel, ...(accounts === undefined ? {} : { accounts }), mintProjectId: () => nextId?.() ?? mintProjectId(), mintSpaceId: () => nextId?.() ?? mintSpaceId(),
        forRequest: (forRequest) => (signal) => losing(forRequest(signal), armed),
    });
    const closers: Array<() => Promise<unknown>> = [() => h.close()];
    t.after(async () => { for (const close of closers.reverse()) await close(); });
    const startedAt = Math.floor(h.clock.now() / 1000);
    const anchor = mintTestAnchor();
    const material = testMaterial(anchor, { terms: (key) => (key.state === 'in_service' ? { nbf: startedAt - DAY_S, exp: startedAt + 90 * DAY_S } : null) });
    const authority = testAuthority();
    const masker = await startMaskerServer({
        store: storeOf(material.text), anchor: anchor.spec, clock: h.clock.now, scheduler: manualScheduler(), ner: nerDouble({}), judge: judgeDouble(), chat: chatDouble(), port: 0,
        tls: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, sink: { write: () => {} },
    });
    closers.push(() => masker.close());
    const tls = { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca };
    const real = createMaskerChannel({ origin: `https://127.0.0.1:${masker.port}`, tls });
    const nowhere = createMaskerChannel({ origin: `https://127.0.0.1:${await closedPort()}`, tls });
    const world: CreationWorld = {
        h, masker, mints: [], down: false, whileMinting: null,
        get nextId() { return nextId; },
        set nextId(next) { nextId = next; },
        loseNextCommit: () => new Promise<void>((resolve) => { lose = resolve; }),
    };
    minting = async (asked, signal, traceId, budgetMs) => {
        try {
            const step = world.whileMinting;
            world.whileMinting = null;
            if (step !== null) await step();
            const answer = await (world.down ? nowhere : real).keyMint(asked, signal, traceId, budgetMs);
            world.mints.push({ asked, answer });
            return answer;
        } catch (error) {
            world.mints.push({ asked, answer: null });
            throw error;
        }
    };
    return world;
}
