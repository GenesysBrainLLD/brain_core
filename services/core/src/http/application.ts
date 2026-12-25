// The binding's composition: the routes over the process's database client and its identity port, behind two listeners, one a plane
// of the surface each (packages/surface/src/declaration.ts) -- the PUBLIC one, what a client of the world reaches, and the INTERNAL
// one, the masked ingest and the edge's calls, its admissions, its search, the job's state it reads and a credential read alone, each
// the masker's alone, on its service identity (edgeRoutes.ts, edgeSearchRoutes.ts). Each serves its plane's operations alone, and the
// public one answers an internal path 404: two listeners, which the deploy binds to two ports, are the barrier. The masker is a channel
// on the internal network's mTLS (services/core/src/masker/channel.ts), given, and so are its certificates; the identity port is the
// deployment's (packages/auth-server). The proofs are wired here, from the configured public origins (packages/seal/src/htu.ts):
// a composition with no origin, or one that is not canonical, fails here, not at a request. The central logger is given too, one for
// the process (services/core/src/log/coreLogger.ts): the two listeners write each request's line with it. Given none, nothing is
// written. What the API's process starts with startHttpServer, once for each, on its settings (services/core/src/process/api.ts).

import type { CertificateDocument } from '../../../../packages/anchor/src/index.ts';
import type { SessionTerminator, TokenVerifier } from '../../../../packages/auth-server/src/index.ts';
import type { decideSpaceWrite } from '../../../../packages/kernel-authorization/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { FactEmbedder } from '../embedding/factEmbedder.ts';
import type { QuestionVector, Unread } from '../embedding/queryEmbedder.ts';
import type { EmbeddingTransport } from '../embedding/transport.ts';
import type { CoreLogger, RequestLines } from '../log/coreLogger.ts';
import { queryEmbedderLines } from '../log/embedderLines.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { createViewVocabularyCache } from '../search/readerView.ts';
import { createSessionReader } from '../session/sessions.ts';
import { createAppRoutes } from './appRoutes.ts';
import { createClosingGrantRoutes } from './closingGrantRoutes.ts';
import { createDeletionRoutes } from './deletionRoutes.ts';
import { createChatDeletionRoutes } from './chatDeletionRoutes.ts';
import { createAuthenticationExchange } from './authenticationExchange.ts';
import { createMaskerCertificatesRoute, servedIngressKids } from './certificatesRoute.ts';
import { isCredentialRefused } from '../../../../packages/model-client/src/index.ts';
import type { AccountsClient } from '../accounts/client.ts';
import { createProjectRegistrar } from '../accounts/registration.ts';
import { createProjectRoute, createSpaceRoute } from './creationRoutes.ts';
import { createDiscoveryRoute } from './discoveryRoute.ts';
import { createEdgeRoutes } from './edgeRoutes.ts';
import { createEdgeSearchRoutes } from './edgeSearchRoutes.ts';
import { createEdgeTokenRoute } from './edgeTokenRoute.ts';
import { ticketKeyOf } from './admissionTicket.ts';
import { createFeedRoute } from './feedRoute.ts';
import { createIngestRoute } from './ingestRoute.ts';
import { createPolicyRoutes } from './policyRoute.ts';
import { readProjectStatus } from '../repositories/accountPort.ts';
import { ProjectNotAdmitted } from './answers.ts';
import { createProjectSettingsRoute } from './projectSettingsRoute.ts';
import { createCredentialLimiter, type CredentialLimiter } from './credentialLimits.ts';
import { createCredentialRoute } from './credentialRoute.ts';
import { createJobRoute } from './jobRoute.ts';
import { createKeyRoutes } from './keyRoutes.ts';
import { createAuthorizationServerRoutes, type AuthorizationServerOptions } from './oauthRoutes.ts';
import { stateKeyOf } from '../oauth/stateCookie.ts';
import { createRequestProofVerifier } from './requestProof.ts';
import { createLogoutRoute } from './logoutRoute.ts';
import { createDeleteEndUserRoute, createEndUserRoute } from './endUserRoutes.ts';
import { createConversationListRoute } from './conversationListRoute.ts';
import { createConversationRoute } from './conversationRoutes.ts';
import { createPersonRequestRoutes } from './personRequestRoutes.ts';
import { changeOwnersOf } from '../repositories/changeOwners.ts';
import { createErasureRoutes } from './erasureRoutes.ts';
import { createEdgeIdentityListRoute, createIdentityListRoute } from './identityListRoute.ts';
import { createIdentityRoutes } from './identityRoutes.ts';
import { createPeopleRoutes } from './peopleRoutes.ts';
import { createRotationRoute } from './rotationRoute.ts';
import { createSealedIngestRoute } from './sealedIngestRoute.ts';
import { createSpacesRoute } from './spacesRoute.ts';
import { createTypeRoutes } from './typeRoutes.ts';
import { createSearchRoute } from './searchRoute.ts';
import { createMaskedHistoryRoute } from './historyRoutes.ts';
import { createHistoryRoute, createTurnRoute } from './turnRoute.ts';
import { REQUEST_DEADLINE_MS, createRequestListener, type Answered, type DeadlineTimer } from './server.ts';
import { createSurfaceRoute } from './surfaceRoute.ts';
import { createToolRoutes } from './toolRoute.ts';

export type CoreApplicationOptions = {
    readonly database: DatabaseHandle;
    /** The identity port, asked at the exchange alone. */
    readonly verifier: TokenVerifier;
    /** The provider's half of the closure of a compromise, which the exchange asks for a closure alone. */
    readonly terminator: SessionTerminator;
    /**
     * The core's configured public origins, each canonical (packages/seal/src/htu.ts), one at least: what every proof's `htu` is
     * compared with, never `Host` nor `X-Forwarded-*`. An alias is listed here, or it is another origin; a deploy's prefix is
     * written in the origin.
     */
    readonly publicOrigins: readonly string[];
    /** The core's channel to the masker, on the internal network's mTLS: the sealed ingest's masking and fingerprint, a creation's mint. */
    readonly masker: MaskerChannel;
    /** The masker's certificates and the main root's revocations, as the deploy configures them: what GET /v1/masker/certificates serves. */
    readonly maskerCertificates: CertificateDocument;
    /** The embeddings' transport and their model as the address names it: the sealed search's vector of its masked question. */
    readonly embeddings: { readonly transport: EmbeddingTransport; readonly embeddingModelName: string };
    /** A session's lifetime, in seconds; the session layer's default unless given. */
    readonly sessionLifetimeSeconds?: number;
    /** Epoch milliseconds, the one clock of the sessions and the routes: `Date.now` unless given. */
    readonly now?: () => number;
    readonly deadlineMs?: number;
    readonly graceMs?: number;
    readonly timer?: DeadlineTimer;
    readonly onAnswered?: (answered: Answered) => void;
    /** The process's central logger: none, and nothing is written. */
    readonly logger?: CoreLogger;
    /** Milliseconds that only go forward, each request's duration on its line: `performance.now` unless given. */
    readonly clock?: () => number;
    /** The write gate: decideSpaceWrite, unless a test counts its calls. */
    readonly decideWrite?: typeof decideSpaceWrite;
    /** The ingest job's id: the route's own, unless a test gives one. */
    readonly mintJobId?: () => string;
    /** A new project's id, and a new Space's: the creation's own, unless a test gives them. */
    readonly mintProjectId?: () => string;
    readonly mintSpaceId?: () => string;
    /** The limits per credential, this replica's (credentialLimits.ts): the provisional CREDENTIAL_LIMITS on the clock unless given. */
    readonly limiter?: CredentialLimiter;
    /** Epoch milliseconds on the clock `now` reads: when the process began to serve, before which its limits know nothing of an app (credentialLimits.ts, unseenTokens); its first request's unless given. */
    readonly startedAt?: number;
    /**
     * The core's key of the edge's admission tickets (admissionTicket.ts), 32 bytes at least, the core's alone: what the edge's admission
     * MACs and the masked ingest verifies, and what the key of the OAuth state's cookie is derived from (oauth/stateCookie.ts). Refused at
     * the construction when absent or short. Never named with the masker's prefix.
     */
    readonly admissionTicketKey: Uint8Array;
    /** The ticket key before its last routine rotation, kept so that a follower's cursor sealed under it still opens (feedCursor.ts); none where none is kept. */
    readonly admissionTicketKeyPrevious?: Uint8Array | null;
    /** The key the change rows' owners are derived under (repositories/changeOwners.ts), the worker's too. */
    readonly ownerKey: Uint8Array;
    /** What asks the account service for a project's place, where the installation answers to one: null, said and never left out, and a project is created on the core's word alone. */
    readonly accounts: Pick<AccountsClient, 'askPlace'> | null;
    /** The account service's address the description tells the clients (surface.ts): null, said and never left out, and it tells them of none. */
    readonly accountsPublicUrl: string | null;
    /**
     * The hosted MCP's authorization server (oauthRoutes.ts): its issuer and the one resource it grants, the identity port's sign-in at
     * the provider and its user's state; the client metadata's fetch, the limit per address and the store that mints the provisional
     * ones unless given.
     */
    readonly authorizationServer: Omit<AuthorizationServerOptions, 'database' | 'now' | 'stateKey'>;
};

/** A request listener, as Node's server calls it. */
export type RequestListener = ReturnType<typeof createRequestListener>;

/** The core's two listeners: the public plane's, and the internal one's. */
export type CoreListeners = { readonly public: RequestListener; readonly internal: RequestListener };

/**
 * The binding's two request listeners, each request ended with its deadline. A deadline past the statements' bound on the server is refused, a
 * route's longer one aside, each of whose statements the bound still holds: the server would end a statement before the request's deadline,
 * which the bound is set never to do (packages/db/src/index.ts, STATEMENT_POLICY); so is an admission ticket's key absent or short.
 */
export function createCoreListeners(options: CoreApplicationOptions): CoreListeners {
    const { database } = options;
    const deadlineMs = options.deadlineMs ?? REQUEST_DEADLINE_MS;
    const bound = database.statements.statementTimeoutMs;
    if (bound !== null && bound < deadlineMs) {
        throw new TypeError(`a request's deadline, ${deadlineMs} ms, is past its statements' bound on the server, ${bound} ms`);
    }
    const now = options.now ?? Date.now;
    const ticketKey = ticketKeyOf(options.admissionTicketKey);
    // A follower's cursor opens under the ticket key or the one before its last routine rotation, where it is kept (feedCursor.ts).
    const ticketKeys = [ticketKey, ...(options.admissionTicketKeyPrevious == null ? [] : [ticketKeyOf(options.admissionTicketKeyPrevious)])];
    const verifyRequestProof = createRequestProofVerifier({ origins: options.publicOrigins, now });
    const reader = createSessionReader({ store: new PostgresSessionStore(database.db), now });
    const limiter = options.limiter ?? createCredentialLimiter({ now, ...(options.startedAt === undefined ? {} : { startedAt: options.startedAt }) });
    const queryEmbedder = new FactEmbedder({ transport: options.embeddings.transport, embeddingModelName: options.embeddings.embeddingModelName });
    const administration = { database, verifyRequestProof, now };
    const creation = { database, reader, masker: options.masker, verifyRequestProof, limiter };
    const apps = createAppRoutes(administration);
    const keys = createKeyRoutes({ ...administration, origins: options.publicOrigins });
    const people = createPeopleRoutes(administration);
    const grants = createClosingGrantRoutes(administration);
    const types = createTypeRoutes({ ...administration, masker: options.masker, reader, limiter });
    const identities = createIdentityRoutes({ ...administration, masker: options.masker });
    const changeOwners = changeOwnersOf(options.ownerKey);
    const erasures = createErasureRoutes({ ...administration, masker: options.masker, changeOwners });
    const identityList = createIdentityListRoute({ ...administration, masker: options.masker });
    const policy = createPolicyRoutes(administration);
    const deletions = createDeletionRoutes({ ...administration, masker: options.masker });
    const chatDeletions = createChatDeletionRoutes({ database, reader, verifyRequestProof, masker: options.masker, now, limiter });
    const requests = createPersonRequestRoutes({ ...administration, limiter });
    const authorization = createAuthorizationServerRoutes({ ...options.authorizationServer, database, now, stateKey: stateKeyOf(ticketKey) });
    const edge = createEdgeRoutes({ database, ticketKey, now, ...(options.decideWrite === undefined ? {} : { decide: options.decideWrite }) });
    const edgeList = createEdgeIdentityListRoute({ database, now });
    // A question's vector, its text cut told on a line of the request it is for; or why its model gave none, what the request is answered by.
    const queryEmbedding = {
        embed: async (masked: string, project: { readonly id: string; readonly incarnation: string }, signal: AbortSignal, lines: RequestLines | undefined): Promise<QuestionVector> => {
            let unread: Unread | null = null;
            try {
                const vector = await queryEmbedder.embedQuery(masked, project.id, { signal, project, ...queryEmbedderLines(lines), onUnread: (why) => { unread = why; } });
                return vector ?? unread;
            } catch (error) {
                // With the account port on, the gateway admits each project by itself: its 401 is one it has not learned of yet, or one suspended,
                // closing or gone, which it learned before this request's gate read it.
                if (options.accounts === null || !isCredentialRefused(error)) throw error;
                throw new ProjectNotAdmitted(await readProjectStatus(database.db, project), { cause: error });
            }
        },
        embeddingModel: queryEmbedder.embeddingModel,
    };
    // One cache of the readers' views for both search routes and the opened tools': a view's summary is the same whichever route asks it.
    const vocabulary = createViewVocabularyCache();
    const edgeSearch = createEdgeSearchRoutes({ database, ticketKey, now, ...queryEmbedding, vocabulary, masker: options.masker });
    // The agent's tools opened to outside agents, one route a tool of the table (packages/masker-wire/src/tools.ts), each bound below by its name.
    // The ingress keys the certificates served certify, read once: an envelope sealed to another is refused before any statement.
    const ingress = servedIngressKids(options.maskerCertificates);
    const tools = createToolRoutes({ database, reader, masker: options.masker, origins: options.publicOrigins, ingress, now, limiter, ...queryEmbedding, vocabulary });
    const boundary = {
        ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }),
        ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
        ...(options.timer === undefined ? {} : { timer: options.timer }),
        ...(options.onAnswered === undefined ? {} : { onAnswered: options.onAnswered }),
        ...(options.logger === undefined ? {} : {
            log: { logger: options.logger, pool: () => database.connections(), ...(options.clock === undefined ? {} : { clock: options.clock }) },
        }),
    };
    return Object.freeze({
        public: createRequestListener({
            plane: 'core',
            handlers: {
                createSession: createAuthenticationExchange({
                    database, verifier: options.verifier, terminator: options.terminator, origins: options.publicOrigins, now,
                    ...(options.sessionLifetimeSeconds === undefined ? {} : { lifetimeSeconds: options.sessionLifetimeSeconds }),
                }),
                deleteCurrentSession: createLogoutRoute({ database, verifyRequestProof, now }),
                rotateClientKey: createRotationRoute({ database, origins: options.publicOrigins, now }),
                getJob: createJobRoute({ database, reader, now, limiter, verifyRequestProof }),
                getCurrentCredential: createCredentialRoute({ database, now, limiter, verifyRequestProof }),
                getSurface: createSurfaceRoute(options.accountsPublicUrl),
                ingestMemory: createSealedIngestRoute({
                    database, reader, masker: options.masker, origins: options.publicOrigins, ingress, now, limiter,
                    ...(options.decideWrite === undefined ? {} : { decide: options.decideWrite }),
                    ...(options.mintJobId === undefined ? {} : { mintJobId: options.mintJobId }),
                }),
                search: createSearchRoute({ database, reader, masker: options.masker, origins: options.publicOrigins, ingress, now, limiter, ...queryEmbedding, vocabulary }),
                toolRecords: tools.toolRecords,
                toolUnitHistory: tools.toolUnitHistory,
                toolEntity: tools.toolEntity,
                toolRead: tools.toolRead,
                toolRecordSearch: tools.toolRecordSearch,
                toolPrivate: tools.toolPrivate,
                listApps: apps.listApps,
                createApp: apps.createApp,
                getApp: apps.getApp,
                updateApp: apps.updateApp,
                deleteApp: apps.deleteApp,
                deleteDocument: deletions.deleteDocument,
                deleteSpace: deletions.deleteSpace,
                deleteProject: deletions.deleteProject,
                listKeys: keys.listKeys,
                createKey: keys.createKey,
                getKey: keys.getKey,
                revokeKey: keys.revokeKey,
                adoptKey: keys.adoptKey,
                revokeKeysHeldBy: keys.revokeKeysHeldBy,
                createProject: createProjectRoute({ ...creation, registrar: options.accounts === null ? null : createProjectRegistrar(options.accounts, options.ownerKey), ...(options.mintProjectId === undefined ? {} : { mintId: options.mintProjectId }) }),
                createSpace: createSpaceRoute({ ...creation, ...(options.mintSpaceId === undefined ? {} : { mintId: options.mintSpaceId }) }),
                updateProject: createProjectSettingsRoute(administration),
                getPolicy: policy.getPolicy,
                putPolicy: policy.putPolicy,
                listAdministrators: people.listAdministrators,
                addAdministrator: people.addAdministrator,
                removeAdministrator: people.removeAdministrator,
                listMembers: people.listMembers,
                addMember: people.addMember,
                removeMember: people.removeMember,
                createClosingGrant: grants.createClosingGrant,
                listClosingGrants: grants.listClosingGrants,
                deleteClosingGrant: grants.deleteClosingGrant,
                declareType: types.declareType,
                closeType: types.closeType,
                listTypes: types.listTypes,
                linkIdentities: identities.linkIdentities,
                vetoIdentities: identities.vetoIdentities,
                unmergeIdentities: identities.unmergeIdentities,
                removeUnmerge: identities.removeUnmerge,
                listIdentities: identityList.listIdentities,
                proposeErasure: erasures.proposeErasure,
                confirmErasure: erasures.confirmErasure,
                getErasure: erasures.getErasure,
                getErasureRecipients: erasures.getErasureRecipients,
                createEndUser: createEndUserRoute({ database, verifyRequestProof, now, limiter }),
                deleteEndUser: createDeleteEndUserRoute({ database, verifyRequestProof, now, limiter }),
                createConversation: createConversationRoute({ database, reader, verifyRequestProof, now, limiter }),
                listConversations: createConversationListRoute({ database, reader, verifyRequestProof, now, limiter }),
                sendMessage: createTurnRoute({ database, reader, masker: options.masker, origins: options.publicOrigins, ingress, now, limiter, ...queryEmbedding, vocabulary }),
                readHistory: createHistoryRoute({ database, reader, masker: options.masker, origins: options.publicOrigins, ingress, now, limiter, vocabulary }),
                readMaskedHistory: createMaskedHistoryRoute({ database, reader, verifyRequestProof, now, limiter }),
                readChanges: createFeedRoute({ database, reader, verifyRequestProof, now, limiter, ticketKeys, changeOwners }),
                deleteConversation: chatDeletions.deleteConversation,
                deleteMessage: chatDeletions.deleteMessage,
                forgetFacts: chatDeletions.forgetFacts,
                askErasure: requests.askErasure,
                askVeto: requests.askVeto,
                getPersonRequest: requests.getPersonRequest,
                listPersonRequests: requests.listPersonRequests,
                closePersonRequest: requests.closePersonRequest,
                listProjects: createDiscoveryRoute({ database, reader, verifyRequestProof }),
                listSpaces: createSpacesRoute({ database, reader, verifyRequestProof, limiter }),
                getMaskerCertificates: createMaskerCertificatesRoute({ document: options.maskerCertificates }),
                createEdgeToken: createEdgeTokenRoute({ database, reader, verifyRequestProof }),
                getAuthorizationServerMetadata: authorization.getAuthorizationServerMetadata,
                oauthAuthorize: authorization.oauthAuthorize,
                oauthCallback: authorization.oauthCallback,
                oauthConsent: authorization.oauthConsent,
                oauthToken: authorization.oauthToken,
            },
            ...boundary,
        }),
        internal: createRequestListener({
            plane: 'internal',
            handlers: {
                internalIngestMasked: createIngestRoute({
                    database, now, ticketKey,
                    ...(options.mintJobId === undefined ? {} : { mintJobId: options.mintJobId }),
                }),
                internalEdgeAdmit: edge.internalEdgeAdmit,
                internalEdgeGetJob: edge.internalEdgeGetJob,
                internalEdgeCredential: edge.internalEdgeCredential,
                internalEdgeListSpaces: edge.internalEdgeListSpaces,
                internalEdgeAdmitSearch: edgeSearch.internalEdgeAdmitSearch,
                internalEdgeSearch: edgeSearch.internalEdgeSearch,
                internalEdgeListIdentities: edgeList.internalEdgeListIdentities,
            },
            ...boundary,
        }),
    });
}
