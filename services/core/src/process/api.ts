// The API's process, composed from its settings (settings.ts): the core's two listeners (services/core/src/http/application.ts), each on a
// port of its own -- the public plane's, HTTP behind the deploy's proxy, and the internal one's, on the channel's mTLS --, on a pool of its
// own, with the client of the vectors' model, the channel to the masker, whose completions are a search's answer's, and the identity
// port. Nothing listens before every setting holds.
// ITS END: nothing new is taken -- no connection, and a request that comes on one kept while the end lasts is answered as one past its
// deadline, 503 and when to ask again, 408 where it has a body --, what is in flight is answered, its connection closed behind it, and what
// is still in flight past the drain is ended as its own deadline ends it, answered by its code; then the pool closes.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { createProviderSignIn, createSessionTerminator, createTokenVerifier, createUserStateReader } from '../../../../packages/auth-server/src/index.ts';
import { ModelClient } from '../../../../packages/model-client/src/index.ts';
import { createAccountsClient } from '../accounts/client.ts';
import { createCoreListeners, type RequestListener } from '../http/application.ts';
import { CertificatesRefused } from '../http/certificatesRoute.ts';
import { DEADLINE_GRACE_MS, REQUEST_DEADLINE_MS, SYSTEM_TIMER, startHttpServer, type DeadlineTimer, type StartOptions, type StartedServer } from '../http/server.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { createMaskerChannel } from '../masker/channel.ts';
import { CORE_SETTINGS, StartRefused } from './names.ts';
import { after, live, type Owned, type Up } from './own.ts';
import { connectPool, heldChannel, readApiSettings, type ApiSettings, type ListenSettings } from './settings.ts';

/** How long what is in flight at the end runs on: a request's own deadline, so that only one given a longer one is cut. */
export const API_DRAIN_MS = REQUEST_DEADLINE_MS;

/** The bound on an answer once its request's deadline passed: the boundary's grace, and room to write it. */
export const CUT_MS = DEADLINE_GRACE_MS + 500;

/**
 * The requests' deadlines, which the end moves: told to refuse, a request's first deadline passes as it is armed -- it is armed for
 * REQUEST_DEADLINE_MS, which no extension and no grace is --, so that its route sends nothing; told to pass, every one armed passes.
 */
function endableDeadlines(): { readonly timer: DeadlineTimer; refuse(): void; pass(): void } {
    const armed = new Set<() => void>();
    let refusing = false;
    return {
        timer: (ms, fire) => {
            if (refusing && ms === REQUEST_DEADLINE_MS) {
                fire();
                return () => {};
            }
            const disarm = SYSTEM_TIMER(ms, () => pass());
            const gone = () => {
                disarm();
                armed.delete(pass);
            };
            const pass = () => {
                gone();
                fire();
            };
            armed.add(pass);
            return gone;
        },
        refuse() { refusing = true; },
        pass() { for (const pass of [...armed]) pass(); },
    };
}

/** What the listeners have in flight; told to stop, each connection is closed behind the last answer it waits for, so that a request read behind another is answered too. */
function inFlight(): { readonly of: (listener: RequestListener) => RequestListener; stop(): void; answered(): Promise<void> } {
    const last = new Map<Socket, ServerResponse>();
    const waiting: Array<() => void> = [];
    let answers = 0;
    let stopping = false;
    const closing = (res: ServerResponse) => { if (!res.headersSent) res.setHeader('connection', 'close'); };
    return {
        of: (listener) => (req: IncomingMessage, res: ServerResponse) => {
            const { socket } = req;
            const before = last.get(socket);
            answers += 1;
            last.set(socket, res);
            res.once('close', () => {
                answers -= 1;
                if (last.get(socket) === res) last.delete(socket);
                if (answers === 0) for (const resolve of waiting.splice(0)) resolve();
            });
            if (stopping) {
                if (before?.headersSent === false) before.removeHeader('connection');
                closing(res);
            }
            listener(req, res);
        },
        stop() {
            stopping = true;
            for (const res of last.values()) closing(res);
        },
        answered: () => new Promise((resolve) => { if (answers === 0) resolve(); else waiting.push(resolve); }),
    };
}

/** A listener started on its address, one the system does not give refused by its setting's name: the port's, or the host's where it is not this machine's. */
async function listening(listener: RequestListener, at: ListenSettings, names: { readonly host: string; readonly port: string }, tls?: StartOptions['tls']): Promise<StartedServer> {
    try {
        return await startHttpServer(listener, { ...at, ...(tls === undefined ? {} : { tls }) });
    } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'EADDRINUSE') throw new StartRefused(names.port, 'address_in_use');
        if (code === 'EACCES') throw new StartRefused(names.port, 'address_refused');
        if (code === 'EADDRNOTAVAIL') throw new StartRefused(names.host, 'address_refused');
        throw error;
    }
}

/** The API up: its ports, and its end. */
export type StartedApi = Up & { readonly ports: { readonly publicPort: number; readonly internalPort: number } };

/** The API on its settings, its two listeners up, or what refused its start, nothing of it left. */
export async function startApi(settings: ApiSettings, logger: CoreLogger): Promise<StartedApi> {
    const database = connectPool(settings.database);
    const deadlines = endableDeadlines();
    const taking = inFlight();
    const opened: StartedServer[] = [];
    try {
        const models = new ModelClient({ settings: settings.models });
        const { provider, signIn } = settings.identity;
        const listeners = createCoreListeners({
            database,
            verifier: createTokenVerifier(provider),
            terminator: createSessionTerminator(provider),
            publicOrigins: settings.publicOrigins,
            masker: createMaskerChannel(settings.channel),
            maskerCertificates: settings.maskerCertificates,
            embeddings: { transport: models, embeddingModelName: settings.models.embedding.model },
            admissionTicketKey: settings.ticketKey,
            admissionTicketKeyPrevious: settings.ticketKeyPrevious,
            ownerKey: settings.ownerKey,
            accounts: settings.accounts === null ? null : createAccountsClient({ service: settings.accounts }),
            accountsPublicUrl: settings.accountsPublicUrl,
            authorizationServer: { ...settings.authorization, signIn: createProviderSignIn(provider, signIn), userState: createUserStateReader(provider, signIn) },
            timer: deadlines.timer,
            logger,
        });
        const internal = await listening(taking.of(listeners.internal), settings.internal, { host: CORE_SETTINGS.internalHost, port: CORE_SETTINGS.internalPort }, settings.channel.tls);
        opened.push(internal);
        const publicServer = await listening(taking.of(listeners.public), settings.public, { host: CORE_SETTINGS.publicHost, port: CORE_SETTINGS.publicPort });
        opened.push(publicServer);
        const portOf = (server: StartedServer) => Number(new URL(server.url.replace(/%[^\]]*/, '')).port);
        return {
            ports: { publicPort: portOf(publicServer), internalPort: portOf(internal) },
            async close({ drainMs = API_DRAIN_MS } = {}) {
                deadlines.refuse();
                taking.stop();
                for (const server of opened) server.stop();
                await Promise.race([taking.answered(), after(drainMs)]);
                deadlines.pass();
                await Promise.race([taking.answered(), after(CUT_MS)]);
                // What is left is idle, or takes none of its answer; what closes it is not waited for.
                for (const server of opened) server.close().catch(() => {});
                await database.close();
            },
        };
    } catch (error) {
        await Promise.all([...opened.map((server) => server.close().catch(() => {})), database.close()]);
        throw error instanceof CertificatesRefused ? new StartRefused(CORE_SETTINGS.maskerCertificatesFile, 'malformed') : error;
    }
}

/** The API's process, to its exit code. */
export const runApi = (owned: Owned): Promise<number> => live('api', owned, async () => {
    const settings = readApiSettings(owned.environment);
    await heldChannel(settings);
    return startApi(settings, owned.logger);
});
