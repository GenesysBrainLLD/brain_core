// The binding as its suites run it: a scratch database with the delivered schema, the product's client reached through the relay that
// reads the server's own statement log (services/core/src/repositories/testing/statementLog.ts), the identity port through its one door
// with a key set this harness answers, and the binding's own composition (services/core/src/http/application.ts), its two listeners
// started by startHttpServer as a process starts them; a request goes to the listener of its path's plane unless a suite names one.
// A CLIENT THAT SEALS is what the suites are: `bearerFor` runs the whole bound exchange through packages/client, and the harness signs
// a real GB-Request-Proof, for CONFIGURED_ORIGINS, on every request to a route that declares one, unless a suite says otherwise.
// EVERY REFUSAL IS CHECKED here (refusals.ts), whatever the suite asserts, and so is every line the central logger refused. Time is
// the suite's: one clock for the sessions and the lines, and the deadline's timer fired by the suite, never by a sleep; the process
// is put in UTC first, as the server refuses any other zone. The masker is one whose every call is unavailable unless a suite hands
// its own, and the authorization server's sign-in and user state the identity provider's double's.

import type { CertificateDocument } from '../../../../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor } from '../../../../../packages/anchor/src/testing/testAnchor.ts';
import type { ProviderSignIn, SessionTerminator, UserStateReader } from '../../../../../packages/auth-server/src/index.ts';
import { generateKeyPairSync } from 'node:crypto';
import https from 'node:https';
import { connect } from 'node:net';
import { connect as connectTls } from 'node:tls';
import { connectDatabase, type DatabaseHandle, type StatementPolicy } from '../../../../../packages/db/src/index.ts';
import type { decideSpaceWrite } from '../../../../../packages/kernel-authorization/src/index.ts';
import { SERVICE_IDENTITY } from '../../../../../packages/masker-wire/src/index.ts';
import { testAuthority, type TestAuthority } from '../../../../../packages/masker-wire/src/testing/certificates.ts';
import { embeddingDouble } from '../../embedding/testing/transport.ts';
import type { EmbeddingTransport } from '../../embedding/transport.ts';
import { createCoreLogger, type CoreLineWriter } from '../../log/coreLogger.ts';
import { MaskerUnavailable, type MaskerChannel } from '../../masker/channel.ts';
import type { AddressLimiter } from '../../oauth/addressLimits.ts';
import type { MetadataFetch } from '../../oauth/clientMetadata.ts';
import { admissionMark, admissionOrder, TEST_RESOURCE } from '../../repositories/testing/edgeCredentials.ts';
import { heldRelay, type HeldRelay, type HeldRelayOptions } from '../../repositories/testing/heldRelay.ts';
import { statementLog, type StatementLog } from '../../repositories/testing/statementLog.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../repositories/testing/scratchDatabase.ts';
import { searchWorld } from '../../repositories/testing/searchWorld.ts';
import { identityProvider, type IdentityProvider } from '../../session/testing/identityProvider.ts';
import { exchangeProof, generateClientKey, importClientKey, newNonceSalt, nonceCommitment, requestProof, rotationProofs, type KeyHeld, type PrivateKeyJwk } from '../../../../../packages/client/src/index.ts';
import { ticketKeyOf, type TicketKey } from '../admissionTicket.ts';
import { createCoreListeners, type CoreApplicationOptions } from '../application.ts';
import type { CredentialLimiter } from '../credentialLimits.ts';
import type { AuthorizationServerOptions } from '../oauthRoutes.ts';
import { REQUEST_PROOF_HEADER } from '../requestProof.ts';
import { createRequestListener, startHttpServer, type Answered, type DeadlineTimer, type Handler, type StartedServer } from '../server.ts';
import { TEST_ADMISSION_TICKET_KEY, testTicket, testTicketKey } from './admissionTicket.ts';
import { checkRefusal, declaresRequestProof, listenerOf, type Listener } from './refusals.ts';
import { TEST_OWNER_KEY } from '../../repositories/testing/changeOwners.ts';

process.env.TZ = 'UTC';

export { refusal, type Listener } from './refusals.ts';
export { TEST_ADMISSION_TICKET_KEY, testTicket, testTicketKey } from './admissionTicket.ts';

/** The origins the suites' application is configured with, a listed alias beside the principal: never the loopback's address its requests go to. */
export const CONFIGURED_ORIGINS = Object.freeze(['https://api.suite.example', 'https://api.eu.suite.example']);

/** The origin a suite's client signs, its profile's endpoint. */
export const ORIGIN = CONFIGURED_ORIGINS[0] as string;

/** The instant a harness's clock starts at, in epoch milliseconds: what a world's certificates are made valid around. */
export const HARNESS_START_MS = Date.UTC(2026, 9, 19, 12, 0, 0);

/**
 * The instant the harness's process started unless a suite gives another, an hour before its clock's first: past every app's window, so
 * that an app's bucket its limits have not seen is full, as in a replica up a minute (credentialLimits.ts, unseenTokens).
 */
export const HARNESS_PROCESS_STARTED_MS = HARNESS_START_MS - 3_600_000;

/** A timer the suite fires: armed by the boundary, fired by the suite, disarmed when the request is answered. */
export type ManualTimer = DeadlineTimer & {
    /** Fires every timer armed and not disarmed, in the order armed; how many it fired. */
    fireAll(): number;
    /** How many are armed and not disarmed. */
    armed(): number;
    /** Resolves once a timer is armed and not disarmed, at once when one is: the boundary's word, never a poll. */
    whenArmed(): Promise<void>;
};

export function manualTimer(): ManualTimer {
    const timers = new Map<number, () => void>();
    const waiting: Array<() => void> = [];
    let next = 0;
    const timer = ((_ms: number, fire: () => void) => {
        const id = next++;
        timers.set(id, fire);
        for (const resolve of waiting.splice(0)) resolve();
        return () => { timers.delete(id); };
    }) as ManualTimer;
    timer.whenArmed = () => new Promise<void>((resolve) => { if (timers.size > 0) resolve(); else waiting.push(resolve); });
    timer.fireAll = () => {
        const firing = [...timers.entries()];
        for (const [id] of firing) timers.delete(id);
        for (const [, fire] of firing) fire();
        return firing.length;
    };
    timer.armed = () => timers.size;
    return timer;
}

export type HarnessOptions = {
    /** The provider's half of the closure, a suite's: the double's unless given. */
    readonly terminator?: SessionTerminator;
    readonly statements?: Partial<StatementPolicy>;
    readonly max?: number;
    /** The write gate, for a suite that counts its calls. */
    readonly decideWrite?: typeof decideSpaceWrite;
    readonly deadlineMs?: number;
    /** A relay between the product's client and the server, which can hold its new connections or its cancel requests. */
    readonly relay?: HeldRelayOptions;
    /** The limits per credential: the application's own on the harness's clock, unless a suite hands one. */
    readonly limiter?: CredentialLimiter;
    /** The process's start on the harness's clock, before which the application's limits know nothing of an app: HARNESS_PROCESS_STARTED_MS unless given. */
    readonly startedAt?: number;
    /** The core's channel to the masker: one whose every call is unavailable, unless a suite hands its own. */
    readonly masker?: MaskerChannel;
    /** The embeddings' transport the composition's search embeds its question with: the vectors' double, each text its own vector, unless given. */
    readonly embeddings?: EmbeddingTransport;
    /** The core's owner key, under which the change rows name their owners: TEST_OWNER_KEY unless a suite gives one, as a restore brings it back. */
    readonly ownerKey?: Uint8Array;
    /** What asks the account service for a project's place: none, the port off, unless a suite hands one. */
    readonly accounts?: CoreApplicationOptions['accounts'];
    readonly accountsPublicUrl?: string;
    /** The masker's certificates the public listener serves: a TEST document of this process's, unless a suite hands one. */
    readonly maskerCertificates?: CertificateDocument;
    /** A new project's id, and a new Space's: the creation's own, unless a suite gives them. */
    readonly mintProjectId?: () => string;
    readonly mintSpaceId?: () => string;
    /**
     * Each request's client as the composition is handed it: the harness's own, unless a suite wraps it -- an executor of the suite's
     * own around each, as the creation's world loses one transaction's COMMIT's answer of two in flight (tools/creation/testing/world.ts).
     * The harness's `database` stays the client unwrapped.
     */
    readonly forRequest?: (forRequest: DatabaseHandle['forRequest']) => DatabaseHandle['forRequest'];
    /**
     * What a suite hands the authorization server: the client metadata's fetch, the limit per address, the store that mints, its user's
     * state wrapped, and its sign-in at the provider wrapped.
     */
    readonly authorizationServer?: {
        readonly fetchMetadata?: MetadataFetch;
        readonly limiter?: AddressLimiter;
        readonly store?: AuthorizationServerOptions['store'];
        readonly userState?: (inner: UserStateReader) => UserStateReader;
        readonly signIn?: (inner: ProviderSignIn) => ProviderSignIn;
    };
    /**
     * The composition's key of the admission's tickets and the feed's cursors, and its predecessor: TEST_ADMISSION_TICKET_KEY alone unless
     * a suite gives them, as a restore makes the key anew with none.
     */
    readonly ticketKeys?: { readonly key: Uint8Array; readonly previous: Uint8Array | null };
    /** A database of the suite's own, which the harness opens and leaves to it: a scratch one of its own, dropped at its close, unless given. */
    readonly scratch?: ScratchDatabase;
};

/** The masker of a harness no suite hands one: every call unavailable, as a masker that is down answers. */
const NO_MASKER: MaskerChannel = Object.freeze({
    ingestMask: () => Promise.reject(new MaskerUnavailable()),
    ingestFingerprint: () => Promise.reject(new MaskerUnavailable()),
    epochReseal: () => Promise.reject(new MaskerUnavailable()),
    keyMint: () => Promise.reject(new MaskerUnavailable()),
    derivedMask: () => Promise.reject(new MaskerUnavailable()),
    typeMask: () => Promise.reject(new MaskerUnavailable()),
    completion: () => Promise.reject(new MaskerUnavailable()),
    questionMask: () => Promise.reject(new MaskerUnavailable()),
    turnMask: () => Promise.reject(new MaskerUnavailable()),
    turnFingerprint: () => Promise.reject(new MaskerUnavailable()),
    compute: () => Promise.reject(new MaskerUnavailable()),
    toolMask: () => Promise.reject(new MaskerUnavailable()),
    planCompute: () => Promise.reject(new MaskerUnavailable()),
    replyRender: () => Promise.reject(new MaskerUnavailable()),
    releaseAdmit: () => Promise.reject(new MaskerUnavailable()),
    release: () => Promise.reject(new MaskerUnavailable()),
    erasureKeepPart: () => Promise.reject(new MaskerUnavailable()),
    erasureKeep: () => Promise.reject(new MaskerUnavailable()),
    erasureHandles: () => Promise.reject(new MaskerUnavailable()),
    erasureRewrite: () => Promise.reject(new MaskerUnavailable()),
    erasureOthers: () => Promise.reject(new MaskerUnavailable()),
    erasureReseal: () => Promise.reject(new MaskerUnavailable()),
    erasureForget: () => Promise.reject(new MaskerUnavailable()),
    identityStep: () => Promise.reject(new MaskerUnavailable()),
    identityStage: () => Promise.reject(new MaskerUnavailable()),
    identityClasses: () => Promise.reject(new MaskerUnavailable()),
    identityArchives: () => Promise.reject(new MaskerUnavailable()),
    identityUnlinked: () => Promise.reject(new MaskerUnavailable()),
    identityRuntime: () => Promise.reject(new MaskerUnavailable()),
    identityList: () => Promise.reject(new MaskerUnavailable()),
    places: () => null,
});

/** A masker whose calls are `calls`, every other unavailable, as NO_MASKER answers it. */
export const maskerWith = (calls: Partial<MaskerChannel>): MaskerChannel => Object.freeze({ ...NO_MASKER, ...calls });

let testCertificates: CertificateDocument | null = null;

/** The certificates of a harness no suite hands any: one TEST certificate of a fresh ingress key, a test anchor's root its signer, made once a process. */
function harnessCertificates(): CertificateDocument {
    if (testCertificates === null) {
        const at = Math.floor(HARNESS_START_MS / 1000);
        const key = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
        testCertificates = Object.freeze({ certificates: Object.freeze([certify(mintTestAnchor().principal, key, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: at - 86_400, exp: at + 90 * 86_400 })]) });
    }
    return testCertificates;
}

/** A client's key as the suites hold one: in WebCrypto's hands, or its private JWK, a key a suite wrote to a row. */
export type HeldKey = KeyHeld | PrivateKeyJwk;

/** What a suite says of a request's proof: the harness's own unless given, none, or one of another key or instant. */
export type ProofChoice = false | { readonly key: HeldKey; readonly iat?: number; readonly origin?: string };

export type Reply = { readonly status: number; readonly headers: Headers; readonly body: unknown };

export type Harness = {
    readonly scratch: ScratchDatabase;
    readonly log: StatementLog;
    /** The relay the product's client goes through, when the harness was asked for one. */
    readonly relay: HeldRelay | null;
    readonly database: DatabaseHandle;
    readonly idp: IdentityProvider;
    /** The masker's channel, and its certificates, the listener was composed with. */
    readonly masker: MaskerChannel;
    readonly maskerCertificates: CertificateDocument;
    /** The authorization server's options the composition was handed: what a suite that composes again hands it. */
    readonly authorizationServer: CoreApplicationOptions['authorizationServer'];
    readonly timer: ManualTimer;
    /** Every answer the boundary wrote, with its outcome. */
    readonly answered: Answered[];
    /** Every line the central logger wrote, parsed, in order. */
    readonly lines: Array<Record<string, unknown>>;
    /** The logger the application was composed with: its refusals. */
    readonly logger: CoreLineWriter;
    /** The public listener's server. */
    readonly server: StartedServer;
    /** The internal listener's server. */
    readonly internal: StartedServer;
    /**
     * The key of the admission's tickets the composition was given, TEST material (TEST_ADMISSION_TICKET_KEY), as a route of the edge's
     * channel a suite composes takes it.
     */
    readonly ticketKey: TicketKey;
    /**
     * A ticket of the edge's admission, minted with the composition's key as internalEdgeAdmit mints one: the subject's, for the scope and
     * the key named, the project's incarnation read off its row unless given, its life the ticket's from the harness's clock
     * unless `exp` says otherwise. What a suite of the masked ingest presents in place of an admission it does not make.
     */
    ticketFor(claims: {
        readonly subject: string; readonly projectId: string; readonly spaceId: string; readonly idempotencyKey: string; readonly incarnationId?: string; readonly erasureMark?: number;
        readonly exp?: number;
        /** The memory its admission named as replaced, and the Space its gate admitted it in, as the admission's statement decides them. */
        readonly replaces?: { readonly document: string; readonly space: string | null };
    }): Promise<string>;
    /** The internal listener again, on mTLS as a process serves its channel: the CA of the identities a suite presents to it. */
    readonly service: StartedServer;
    readonly authority: TestAuthority;
    /** The suite's clock, epoch milliseconds. */
    readonly clock: { now(): number; advance(ms: number): void };
    /**
     * A request through fetch, and the answer read whole. With `signal`, a test's own that node:test aborts at its bound, a request still
     * unanswered is ended then: its socket goes and the boundary sees its client leave, where fetch alone would wait out undici's bound on
     * the answer's headers, 300 s. With `service`, to the internal listener on mTLS under a certificate of that common name from its CA.
     */
    request(method: string, path: string, init?: { readonly headers?: Record<string, string>; readonly body?: unknown; readonly rawBody?: string | Buffer;
        readonly signal?: AbortSignal; readonly listener?: Listener; readonly proof?: ProofChoice; readonly service?: string;
        /** 'manual' keeps a redirect for the suite to read, as a browser's step is: the authorization server's answers are redirects. */
        readonly redirect?: 'manual' }): Promise<Reply>;
    /**
     * A request as bytes, for what fetch would not send, to the listener its request line's path goes to unless one is
     * named, or on mTLS under a certificate of `service`'s common name; the status line and the body the server answered.
     */
    raw(bytes: Buffer, listener?: Listener, service?: string): Promise<{ readonly statusLine: string; readonly body: string }>;
    /** A session's bearer for `subject`, minted through the exchange route, bound to a new key the harness keeps. */
    bearerFor(subject: string): Promise<string>;
    /**
     * A session for `subject`, bound to the key it was minted under, `key` a suite's or a new one, that the harness keeps. Through
     * the exchange route; an administrator's with `use: 'admin'` in the exchange's body, for its 15 minutes.
     */
    signIn(subject: string, options?: { readonly key?: KeyHeld; readonly closeCompromise?: boolean; readonly use?: 'data' | 'admin' }): Promise<{ readonly bearer: string; readonly key: KeyHeld }>;
    /** The exchange's body for `subject`, and its key, a token of the provider's committed to it: what a suite then changes, or sends. */
    exchangeBody(subject: string, options?: { readonly key?: KeyHeld; readonly token?: string; readonly closeCompromise?: boolean; readonly use?: 'data' | 'admin' }): Promise<{ readonly body: Record<string, unknown>; readonly key: KeyHeld; readonly nonce: string; readonly providerToken: string }>;
    /** Keeps `key` as the key of `bearer`: an API key a suite wrote, a session's after its rotation. */
    holdKey(bearer: string, key: HeldKey): void;
    /** The key the harness keeps for `bearer`. */
    keyOf(bearer: string): Promise<KeyHeld>;
    /** The GB-Request-Proof a client sends with this request, by the key the harness keeps for its bearer unless one is given. */
    proofFor(bearer: string, method: string, target: string, options?: { readonly key?: HeldKey; readonly body?: string | Uint8Array; readonly headers?: Record<string, string>; readonly iat?: number; readonly origin?: string }): Promise<string>;
    /** A rotation's body, from the key the harness keeps for `bearer` to `next`, at the harness's instant. */
    rotationBody(bearer: string, next: KeyHeld, options?: { readonly iat?: number }): Promise<Record<string, unknown>>;
    close(): Promise<void>;
};

/** A request's headers by their lowercase names, as a proof's `hh` reads them and Node hands them to the route. */
const lowerCased = (headers: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

/** Each closer, the last opened first, every one of them run whatever the one before threw. */
async function closeAll(closers: ReadonlyArray<() => Promise<unknown>>): Promise<void> {
    for (const close of [...closers].reverse()) {
        try {
            await close();
        } catch {
            // the failure that called for the closing is the one the caller sees
        }
    }
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
    // What is open so far, closed if a later step throws: a composition the boundary refuses at its construction, or a
    // server that does not start, leaves no database, connection or server behind it, and the suite's process ends.
    const opened: Array<() => Promise<unknown>> = [];
    try {
        return await started(options, opened);
    } catch (error) {
        await closeAll(opened);
        throw error;
    }
}

async function started(options: HarnessOptions, opened: Array<() => Promise<unknown>>): Promise<Harness> {
    const given = options.scratch;
    const scratch = given ?? await createScratchDatabase();
    if (given === undefined) opened.push(() => scratch.drop());
    const url = new URL(maintenanceUrl());
    url.pathname = `/${scratch.name}`;
    const log = await statementLog(url.toString());
    opened.push(() => log.close());
    const relay = options.relay === undefined ? null : await heldRelay(log.url, options.relay);
    if (relay !== null) opened.push(() => relay.close());
    const database = connectDatabase(relay?.url ?? log.url, { max: options.max ?? 10, ...(options.statements ? { statements: options.statements } : {}) });
    opened.push(() => database.close());
    const idp = await identityProvider();
    const timer = manualTimer();
    const answered: Answered[] = [];
    let instant = HARNESS_START_MS;
    const clock = { now: () => instant, advance: (ms: number) => { instant += ms; } };
    const lines: Harness['lines'] = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } }, now: clock.now });
    /** Fails the request whose answer made the logger refuse a field, by the fields' paths. */
    const refusedBy = (before: number, what: string) => {
        const { total, byPath } = logger.refusals();
        if (total > before) throw new Error(`the central logger refused ${total - before} field(s) of ${what}'s line: ${[...byPath.keys()].join(', ')}`);
    };
    const masker = options.masker ?? NO_MASKER;
    const authorization = options.authorizationServer ?? {};
    const providerSignIn = idp.signIn(`${ORIGIN}/oauth/callback`);
    const authorizationServer: CoreApplicationOptions['authorizationServer'] = {
        issuer: ORIGIN, resource: TEST_RESOURCE, signIn: authorization.signIn === undefined ? providerSignIn : authorization.signIn(providerSignIn),
        userState: authorization.userState === undefined ? idp.userState : authorization.userState(idp.userState),
        ...(authorization.fetchMetadata === undefined ? {} : { fetchMetadata: authorization.fetchMetadata }),
        ...(authorization.limiter === undefined ? {} : { limiter: authorization.limiter }),
        ...(authorization.store === undefined ? {} : { store: authorization.store }),
    };
    const maskerCertificates = options.maskerCertificates ?? harnessCertificates();
    const listeners = createCoreListeners({
        database: options.forRequest === undefined ? database : { ...database, forRequest: options.forRequest(database.forRequest) },
        verifier: idp.verifier,
        terminator: options.terminator ?? idp.terminator,
        now: clock.now,
        timer,
        onAnswered: (a) => answered.push(a),
        logger,
        clock: clock.now,
        publicOrigins: CONFIGURED_ORIGINS,
        ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }),
        ...(options.decideWrite === undefined ? {} : { decideWrite: options.decideWrite }),
        ...(options.limiter === undefined ? {} : { limiter: options.limiter }),
        startedAt: options.startedAt ?? HARNESS_PROCESS_STARTED_MS,
        masker,
        maskerCertificates,
        embeddings: { transport: options.embeddings ?? embeddingDouble(), embeddingModelName: 'text-embedding-3-large' },
        admissionTicketKey: options.ticketKeys?.key ?? TEST_ADMISSION_TICKET_KEY,
        ...(options.ticketKeys?.previous == null ? {} : { admissionTicketKeyPrevious: options.ticketKeys.previous }),
        ownerKey: options.ownerKey ?? TEST_OWNER_KEY,
        accounts: options.accounts ?? null,
        accountsPublicUrl: options.accountsPublicUrl ?? null,
        authorizationServer,
        ...(options.mintProjectId === undefined ? {} : { mintProjectId: options.mintProjectId }),
        ...(options.mintSpaceId === undefined ? {} : { mintSpaceId: options.mintSpaceId }),
    });
    const server = await startHttpServer(listeners.public, { port: 0 });
    opened.push(() => server.close());
    const internal = await startHttpServer(listeners.internal, { port: 0 });
    opened.push(() => internal.close());
    const authority = testAuthority();
    const service = await startHttpServer(listeners.internal, { port: 0, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
    opened.push(() => service.close());
    const urlOf = (listener: Listener) => (listener === 'internal' ? internal.url : server.url);
    const ticketKey = options.ticketKeys === undefined ? testTicketKey() : ticketKeyOf(options.ticketKeys.key);
    const ticketFor: Harness['ticketFor'] = async (claims) => {
        const incarnation = claims.incarnationId ?? (await scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${claims.projectId}`)[0]?.incarnation_id;
        if (incarnation === undefined) throw new Error(`no project ${claims.projectId} to mint a ticket for`);
        // As the admission's statement does (repositories/edgeAdmission.ts), by its own fragments, on the suite's own client: the subject's
        // logout epoch's row written where it has none, and the order the ticket carries; and the project's erasure mark, read before the
        // masking, which the page's held job names (the ingest by document).
        const order = await admissionOrder(scratch.db, claims.subject);
        const mark = claims.erasureMark ?? await admissionMark(scratch.db, claims.projectId);
        return testTicket({ ...claims, incarnationId: incarnation, nowMs: clock.now(), key: ticketKey, logoutOrder: order, erasureMark: mark });
    };
    /** A request on the channel, under a certificate of `commonName`: fetch takes no client's certificate. */
    const onChannel = (commonName: string, method: string, path: string, headers: Record<string, string>, body: string | Buffer | undefined, signal?: AbortSignal) => new Promise<{ readonly status: number; readonly headers: Headers; text(): Promise<string> }>((resolve, reject) => {
        const { hostname, port } = new URL(service.url);
        const sent = https.request({
            hostname, port: Number(port), path, method, agent: false, ...authority.issue(commonName), ca: authority.ca, minVersion: 'TLSv1.3', servername: SERVICE_IDENTITY.core,
            checkServerIdentity: () => undefined, headers: { ...headers, ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }) }, ...(signal === undefined ? {} : { signal }),
        }, (answer) => {
            const chunks: Buffer[] = [];
            answer.on('data', (chunk: Buffer) => chunks.push(chunk));
            answer.on('error', reject);
            answer.on('end', () => {
                const received = new Headers();
                for (const [name, value] of Object.entries(answer.headers)) {
                    if (value !== undefined) received.set(name, Array.isArray(value) ? value.join(', ') : value);
                }
                resolve({ status: answer.statusCode ?? 0, headers: received, text: async () => Buffer.concat(chunks).toString('utf8') });
            });
        });
        sent.on('error', reject);
        sent.end(body);
    });
    const seconds = () => Math.floor(clock.now() / 1000);
    /** Each bearer's client's key, as a client keeps it. */
    const clients = new Map<string, HeldKey>();
    const heldKey = async (key: HeldKey): Promise<KeyHeld> => ('privateKey' in key ? key : importClientKey(key));
    const proofFor: Harness['proofFor'] = async (bearer, method, target, options = {}) => {
        const key = options.key ?? clients.get(bearer);
        if (key === undefined) throw new Error('the harness keeps no key for this bearer: a suite names one');
        return requestProof(await heldKey(key), {
            method, origin: options.origin ?? ORIGIN, target, iat: options.iat ?? seconds(), bearer,
            ...(options.body === undefined ? {} : { body: options.body }), ...(options.headers === undefined ? {} : { headers: lowerCased(options.headers) }),
        });
    };
    const request: Harness['request'] = async (method, path, init = {}) => {
        const refusedBefore = logger.refusals().total;
        const body = init.rawBody ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
        const bearer = /^bearer +(.+)$/i.exec(init.headers?.authorization ?? '')?.[1];
        // A client that holds the key signs, where the route takes a proof; a suite says otherwise, or hands its own header.
        const choice = init.proof;
        const signs = choice !== false && bearer !== undefined && init.headers?.[REQUEST_PROOF_HEADER] === undefined
            && (choice !== undefined || (clients.has(bearer) && declaresRequestProof(method, path)));
        const proofHeader = signs ? {
            [REQUEST_PROOF_HEADER]: await proofFor(bearer as string, method, path, {
                ...(body === undefined ? {} : { body }), ...(init.headers === undefined ? {} : { headers: init.headers }),
                ...(choice === undefined ? {} : { key: choice.key, ...(choice.iat === undefined ? {} : { iat: choice.iat }), ...(choice.origin === undefined ? {} : { origin: choice.origin }) }),
            }),
        } : {};
        const headers = { ...(body === undefined || init.rawBody !== undefined ? {} : { 'content-type': 'application/json' }), ...init.headers, ...proofHeader } as Record<string, string>;
        const response = init.service !== undefined ? await onChannel(init.service, method, path, headers, body, init.signal) : await fetch(`${urlOf(init.listener ?? listenerOf(path))}${path}`, {
            method,
            headers,
            ...(body === undefined ? {} : { body }),
            ...(init.signal === undefined ? {} : { signal: init.signal }),
            ...(init.redirect === undefined ? {} : { redirect: init.redirect }),
        });
        const text = await response.text();
        let parsed: unknown = text;
        try {
            parsed = text === '' ? undefined : JSON.parse(text);
        } catch {
            // not JSON: kept as text
        }
        if (response.status >= 400) checkRefusal(method, path, response.status, response.headers.get('content-type'), parsed);
        refusedBy(refusedBefore, `${method} ${path}`);
        return { status: response.status, headers: response.headers, body: parsed };
    };
    const raw: Harness['raw'] = (bytes, listener, serviceName) => new Promise((resolve, reject) => {
        const refusedBefore = logger.refusals().total;
        const target = /^[A-Z]+ (\S+) /.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1] ?? '/';
        const { hostname, port } = new URL(serviceName !== undefined ? service.url : urlOf(listener ?? listenerOf(target)));
        const socket = serviceName !== undefined
            ? connectTls({ host: hostname, port: Number(port), ...authority.issue(serviceName), ca: authority.ca, minVersion: 'TLSv1.3', servername: SERVICE_IDENTITY.core, checkServerIdentity: () => undefined }, () => socket.end(bytes))
            : connect(Number(port), hostname, () => socket.end(bytes));
        let out = '';
        socket.on('data', (d) => { out += d.toString('latin1'); });
        socket.on('error', reject);
        socket.on('close', () => {
            try {
                refusedBy(refusedBefore, `the raw request to ${target}`);
            } catch (error) {
                reject(error);
                return;
            }
            resolve({ statusLine: out.split('\r\n')[0], body: out.split('\r\n\r\n').slice(1).join('\r\n\r\n') });
        });
    });
    const exchangeBody: Harness['exchangeBody'] = async (subject, options = {}) => {
        const key = options.key ?? await generateClientKey();
        const nonceSalt = newNonceSalt();
        const nonce = await nonceCommitment(key.thumbprint, nonceSalt);
        const providerToken = options.token ?? await idp.token(subject, { claims: { nonce } });
        const closing = options.closeCompromise === true ? { closeCompromise: true } : {};
        const proof = await exchangeProof(key, { origin: ORIGIN, iat: seconds(), providerToken, ...closing });
        return { body: { providerToken, clientKey: key.publicJwk, nonceSalt, proof, ...closing, ...(options.use === undefined ? {} : { use: options.use }) }, key, nonce, providerToken };
    };
    const signIn: Harness['signIn'] = async (subject, options = {}) => {
        const { body, key } = await exchangeBody(subject, options);
        const reply = await request('POST', '/v1/sessions', { body });
        if (reply.status !== 201) throw new Error(`the exchange answered ${reply.status}: ${JSON.stringify(reply.body)}`);
        const { bearer } = reply.body as { bearer: string };
        clients.set(bearer, key);
        return { bearer, key };
    };
    let closing: Promise<void> | null = null;
    return {
        scratch, log, relay, database, idp, masker, maskerCertificates, authorizationServer, timer, answered, lines, logger, server, internal, service, authority, clock, request, raw,
        signIn, exchangeBody, proofFor, ticketKey, ticketFor,
        async bearerFor(subject) {
            return (await signIn(subject)).bearer;
        },
        holdKey(bearer, key) { clients.set(bearer, key); },
        async keyOf(bearer) {
            const key = clients.get(bearer);
            if (key === undefined) throw new Error('the harness keeps no key for this bearer');
            return heldKey(key);
        },
        async rotationBody(bearer, next, options = {}) {
            const key = clients.get(bearer);
            if (key === undefined) throw new Error('the harness keeps no key for this bearer');
            return { ...await rotationProofs(await heldKey(key), next, { origin: ORIGIN, iat: options.iat ?? seconds(), bearer }) };
        },
        async close() {
            // Once, and with nothing left in flight: the deadline, then its grace, fired for every request still open, so
            // that the boundary answers each -- a route that ignores its signal included -- and the server can close. A
            // suite whose test ran out of time before its request was answered closes all the same.
            closing ??= (async () => {
                timer.fireAll();
                timer.fireAll();
                await server.close();
                await internal.close();
                await service.close();
                await database.close();
                await relay?.close();
                await log.close();
                if (given === undefined) await scratch.drop();
            })();
            return closing;
        },
    };
}

/** The rows of a world, written into the harness's scratch database. */
export const rows = (h: Pick<Harness, 'scratch'>) => searchWorld(h.scratch);
