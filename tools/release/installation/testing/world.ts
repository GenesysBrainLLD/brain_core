// The program on the clients' world of the suites (tools/clients/testing/world.ts): the real core on its tables, the masker's real server on
// the doubles of its two runtimes, the edge, and beside the world's ingest worker the core's other runners, the deletions', the erasures' and
// the upkeep's, each passed as the program waits: its clock is the harness's, which nothing but a wait of the program's moves. The models
// are the stand-in that the check's server runs (tools/release/server/testing/provider.ts), over https, each call by the product's own
// client on settings read as its processes read them; and the MCP host's client document is the one that stand-in serves.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'node:https';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { keyPem, testIdentity } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { CHAT_PURPOSES, MODEL_SETTINGS, ModelClient, RELEASE_SETTINGS, lineupOf, readModelSettings, readReleaseSettings, requestsOf } from '../../../../packages/model-client/src/index.ts';
import { EVERY_MODEL } from '../../../../packages/model-client/src/testing/models.ts';
import { promptOf } from '../../../../packages/model-client/src/testing/transport.ts';
import { ORIGIN } from '../../../../services/core/src/http/testing/harness.ts';
import { HOST } from '../../../../services/core/src/oauth/testing/metadataServer.ts';
import { TEST_CHANGE_OWNERS } from '../../../../services/core/src/repositories/testing/changeOwners.ts';
import { maintenanceUrl } from '../../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { EMBEDDING_DIMENSIONS } from '../../../../services/core/src/schema/columns.ts';
import { createDeletionRunner } from '../../../../services/core/src/worker/deletionRunner.ts';
import { ERASURE_PAUSE_MS, createErasureRunner } from '../../../../services/core/src/worker/erasureRunner.ts';
import { createUpkeepRunner } from '../../../../services/core/src/worker/upkeepRunner.ts';
import { chatOn } from '../../../../services/masker/src/model/chat.ts';
import { releaseOn } from '../../../../services/masker/src/model/release.ts';
import { REPO, clientsWorld, type ClientsWorld } from '../../../clients/testing/world.ts';
import { EDGE_ORIGIN, sendTo } from '../../../edge/testing/world.ts';
import type { Installed, Requested } from '../../../rehearsal/doors.ts';
import type { Issuer, Person } from '../../../rehearsal/issuer.ts';
import { NEVER_FIRED } from '../../../sealed/testing/worker.ts';
import { clientDocument } from '../../server/names.ts';
import { CLIENT_PATH, startProvider } from '../../server/testing/provider.ts';
import { Clients, type Place } from '../clients.ts';
import { Kept, type State } from '../kept.ts';
import { NAMES, VALUES_READ } from '../material.ts';
import { Askers, type Carried } from '../people.ts';
import { read, write } from '../program.ts';

export type InstallationWorld = {
    readonly world: ClientsWorld; readonly askers: Askers; readonly kept: Kept; readonly mcpClient: string; readonly said: string[]; readonly say: (line: string) => void;
    /** The program as its next command starts it: each of its people signs in again, and the session kept is the same. */
    readonly again: () => Askers;
    /** The core's workers stopped, as a lesson needs that changes the tables under them: from then on a wait moves the clock alone. */
    readonly rest: () => void;
};

/** A fetch whose requests trust `ca` alone: what NODE_EXTRA_CA_CERTS gives the processes of a server. */
const trusting = (ca: string): typeof fetch => (url, { method, headers, body, signal } = {}) => new Promise((resolve, reject) => {
    const sent = request(String(url), { method, headers: Object.fromEntries(new Headers(headers)), signal: signal ?? undefined, ca }, (answer) => {
        const chunks: Buffer[] = [];
        answer.on('data', (chunk: Buffer) => chunks.push(chunk));
        answer.on('error', reject);
        answer.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: answer.statusCode, headers: { 'content-type': String(answer.headers['content-type']) } })));
    });
    sent.on('error', reject);
    sent.end(body as string | undefined);
});

/** The stand-in as the world's provider: the models of the core and of the masker, and the release's, on it as a server's settings name it, and its MCP host's document. */
async function onTheStandIn(t: TestContext) {
    const authority = testIdentity({ commonName: 'TEST provider authority' });
    const leaf = testIdentity({ commonName: 'localhost', issuer: authority, dnsName: 'localhost' });
    const clientId = `https://${HOST}${CLIENT_PATH}`;
    const standIn = await startProvider({ certificate: leaf.certificate, key: keyPem(leaf), client: clientDocument(clientId), port: 0, host: '127.0.0.1', wait: () => 0, say: () => {} });
    t.after(() => standIn.close());
    const [origin, key, over] = [`https://localhost:${standIn.port}`, 'TEST-provider-key', trusting(authority.certificate)];
    const settings = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: `${origin}/v1`, [MODEL_SETTINGS.apiKey]: key }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
    const release = readReleaseSettings({ [RELEASE_SETTINGS.destination]: 'server-check', [RELEASE_SETTINGS.baseUrl]: `${origin}/v1`, [RELEASE_SETTINGS.model]: 'server-check-release',
        [RELEASE_SETTINGS.cache]: 'none_declared', [RELEASE_SETTINGS.retentionDays]: '0' }, key, 'the release\'s key')!;
    const transport = new ModelClient({ settings, fetch: over });
    return {
        transport, lineup: lineupOf(settings), requests: requestsOf(settings), embeddingModelName: settings.embedding.model, clientId,
        release: releaseOn(new ModelClient({ settings: { ...settings, ...release }, fetch: over }), release),
        document: JSON.parse(await (await over(`${origin}${CLIENT_PATH}`)).text()) as unknown,
    };
}

/** The issuer of the world: its double's people, each her own subject, signed in with no form. */
const issuerOf = (world: ClientsWorld): Issuer => {
    const person = (label: string, username: string, file: string): Person => ({ label, username, subject: username, file });
    return {
        found: async () => null, remove: async () => {}, make: async (label, username, file) => person(label, username, file), renewed: async (label, username, file) => person(label, username, file),
        signedIn: async ({ subject }, start) => new URL(world.h.idp.authorize(start, subject)),
        idToken: ({ subject }, nonce) => world.h.idp.token(subject, { claims: { nonce } }),
    };
};

/** A request of an MCP host's to the world's two origins, each at the port its listener is on. */
const httpsOf = (world: ClientsWorld): Installed['https'] => async (what, url, { method = 'GET', headers = {}, body }): Promise<Requested> => {
    const { origin, pathname, search } = new URL(url);
    if (origin === EDGE_ORIGIN) {
        const answer = await sendTo(world.edge!.port, world.edge!.ca, method, `${pathname}${search}`, headers as Record<string, string>, body === undefined ? undefined : Buffer.from(String(body)));
        return { status: answer.status, headers: answer.headers, text: answer.text };
    }
    if (origin !== ORIGIN) throw new Error(`${what}: ${origin} is none of the world's`);
    const answer = await fetch(`${world.connect}${pathname}${search}`, { method, headers: headers as Record<string, string>, redirect: 'manual', ...(body === undefined ? {} : { body: String(body) }) });
    return { status: answer.status, headers: { ...Object.fromEntries(answer.headers), 'set-cookie': answer.headers.getSetCookie() }, text: await answer.text() };
};

/** A call of the stages' model held until it is let through, as a slow provider holds one: each whose prompt `of` takes. */
export class HeldCall {
    readonly #of: (prompt: string) => boolean;
    #atIt = (): void => {};
    #letGo = (): void => {};
    /** Settled once the worker has made the call. */
    readonly reached = new Promise<void>((resolve) => { this.#atIt = resolve; });
    readonly #let = new Promise<void>((resolve) => { this.#letGo = resolve; });
    /** Whether it is held still, or to come. */
    holding = true;
    constructor(of: (prompt: string) => boolean) { this.#of = of; }
    async before(prompt: string): Promise<void> {
        if (!this.holding || !this.#of(prompt)) return;
        this.#atIt();
        await this.#let;
    }
    letThrough(): void {
        this.holding = false;
        this.#letGo();
    }
}

/** The world, its workers and the program's askers on the clients of `clone`; a call of the stages' model held, where a lesson gives one. */
export async function installationWorld(t: TestContext, clone: string, held?: HeldCall): Promise<InstallationWorld> {
    const { transport, lineup, requests, embeddingModelName, clientId, release, document } = await onTheStandIn(t);
    const world = await clientsWorld(t, {
        edge: true, chat: chatOn(transport, lineup, requests), embeddings: transport, release,
        double: { names: [...NAMES.people.map((surface) => ({ surface, category: 'person' as const })), ...NAMES.organizations.map((surface) => ({ surface, category: 'organization' as const })),
            ...NAMES.places.map((surface) => ({ surface, category: 'city' as const })), ...(['phone', 'street', 'dob'] as const).map((category) => ({ surface: VALUES_READ[category], category }))] },
    });
    const { h } = world;
    world.edge!.hosts.paths.set(CLIENT_PATH, { document });
    const url = new URL(maintenanceUrl());
    url.pathname = `/${h.scratch.name}`;
    const database = connectDatabase(url.toString(), { max: 6 });
    t.after(() => database.close());
    const worker = await world.worker(t, {
        models: { transport: { async chat(asked, options) { await held?.before(promptOf(asked)); return transport.chat(asked, options); } }, lineup, requests }, embeddings: { transport, embeddingModelName },
    });
    const now = () => h.clock.now();
    const masker = world.channel;
    const runners = [
        createDeletionRunner({ database, masker, now }), createErasureRunner({ database, masker, changeOwners: TEST_CHANGE_OWNERS, now, timer: NEVER_FIRED }),
    ];
    let [past, resting] = [0, false];
    const upkeep = createUpkeepRunner({ database, now: () => Date.now() + past, timer: NEVER_FIRED });
    t.after(async () => { for (const runner of [...runners, upkeep]) await runner.close(); });
    const folder = join(world.home, `kept-${randomBytes(3).toString('hex')}`);
    const kept = Kept.made(folder);
    const place: Place = { core: ORIGIN, environment: 'dev', anchor: world.anchor.spec, anchorFile: world.anchorFile, issuer: world.provider.url, appClient: 'genesysbrain-cli', over: { connect: world.connect, now, retries: 0 } };
    const clients = await Clients.of(clone, place, kept.home, { PATH: process.env.PATH ?? '', NODE_OPTIONS: process.env.NODE_OPTIONS ?? '', GB_NOW: '' });
    const carried: Carried = {
        https: httpsOf(world), issuer: issuerOf(world),
        // The two tables an operator's reader reads (deploy/example/rehearsal/audits.sh), as it prints them.
        audits: async (projectId) => (await h.scratch.sql<Array<{ line: unknown }>>`SELECT line FROM (
            SELECT occurred_at, id, jsonb_build_object('table', 'audit_logs') || to_jsonb(a) AS line FROM core.audit_logs a WHERE project_id = ${projectId} AND action = 'served_in_clear'
            UNION ALL SELECT occurred_at, id, jsonb_build_object('table', 'release_audits') || to_jsonb(r) FROM core.release_audits r WHERE project_ref = ${projectId}) audits ORDER BY occurred_at, id`)
            .map(({ line }) => JSON.stringify(line)).join('\n'),
        clock: {
            now,
            // A wait: the harness's clock moved on, and what the worker does meanwhile done.
            async sleep(ms) {
                if (resting) return h.clock.advance(ms);
                // A mark is made by the database's clock, months past the world's: put at the world's, so that what it waits for passes with it.
                for (const table of ['clusters', 'end_users']) await h.scratch.sql`UPDATE core.${h.scratch.sql(table)} SET deleted_at = ${new Date(now())}, created_at = least(created_at, ${new Date(now())}) WHERE deleted_at > ${new Date(now())}`;
                h.clock.advance(ms);
                // While a call is held the worker does not come to rest: the wait ends once the worker is at it.
                await (held?.holding === true ? Promise.race([worker.settled(), held.reached]) : worker.settled());
                if (held?.holding === true) return;
                for (let more = 1; more > 0;) {
                    more = 0;
                    for (const runner of runners) more += await runner.pass();
                    // What the upkeep is asked is due by the database's clock, which no world moves; one put off, by a snapshot a runner still holds, at
                    // its pause's end.
                    for (let owed = 1; owed > 0;) {
                        await upkeep.pass();
                        owed = (await h.scratch.sql`SELECT 1 FROM core.upkeep_asks WHERE asked > served OR kind = 'index' LIMIT 1`).length;
                        if (owed > 0) past += ERASURE_PAUSE_MS.most;
                    }
                }
            },
        },
    };
    const asking = (): Askers => new Askers(clients, kept, carried, { core: ORIGIN, edge: EDGE_ORIGIN, mcpClient: clientId });
    const askers = asking();
    const said: string[] = [];
    return {
        world, askers, kept, mcpClient: clientId, said, say: (line) => { said.push(line); }, rest: () => { resting = true; },
        again: () => { const next = asking(); next.stateSession = askers.stateSession; return next; },
    };
}

/** The world with the program's writing in it, on this tree's clients; and what a reading of it says, a line a difference. */
export async function writtenWorld(t: TestContext): Promise<InstallationWorld & { readonly state: State; readAgain(options?: Parameters<typeof read>[2]): Promise<readonly string[]> }> {
    const w = await installationWorld(t, REPO);
    const n = await write(w.askers, w.kept, 'https://core.example.test', w.mcpClient, w.say);
    assert.equal(n, 1);
    return {
        ...w, state: w.kept.state(1),
        // The lines of a reading, the last of them, its count, left out: a difference each, but for what it did on the way.
        async readAgain(options = {}) {
            const from = w.said.length;
            const differing = await read(w.askers, w.kept, options, w.mcpClient, w.say);
            const lines = w.said.slice(from, -1);
            assert.equal(lines.filter((line) => !/^(?:ended|signed in again|kept as state|not at rest yet|not asked)/.test(line)).length > 0, differing > 0, w.said.at(-1));
            return lines;
        },
    };
}
