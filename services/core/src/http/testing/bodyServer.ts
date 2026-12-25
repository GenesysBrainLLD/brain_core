// The boundary and the routes that read a body, in a process of their own, for services/core/src/http/bodyBudget.test.ts:
// started under a bounded heap, so that a body whose parse would exhaust it ends this process and not the suite's. The
// routes are the product's, composed as services/core/src/http/application.ts composes them -- the exchange on the public
// listener with the rest of its plane, the ingest and the edge's calls on the internal one --, over a database whose every
// use throws DatabaseReached -- the mark that a request was admitted that far --, a masker whose every call throws it too,
// an identity port that rejects every token it is asked about, counting the asks, and an authorization server whose provider
// and client documents throw it too. Each answer is one JSON line on stdout, with the process's peak memory then.

import { generateKeyPairSync } from 'node:crypto';
import { certify, mintTestAnchor } from '../../../../../packages/anchor/src/testing/testAnchor.ts';
import { TokenRejected } from '../../../../../packages/auth-server/src/index.ts';
import type { DatabaseHandle } from '../../../../../packages/db/src/index.ts';
import { SERVICE_IDENTITY } from '../../../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../../../packages/masker-wire/src/testing/certificates.ts';
import { EMBEDDING_SPACE_STAMP } from '../../embedding/space.ts';
import { createSessionReader } from '../../session/sessions.ts';
import { createAppRoutes } from '../appRoutes.ts';
import { createChatDeletionRoutes } from '../chatDeletionRoutes.ts';
import { createDeletionRoutes } from '../deletionRoutes.ts';
import { createAuthenticationExchange } from '../authenticationExchange.ts';
import { createMaskerCertificatesRoute, servedIngressKids } from '../certificatesRoute.ts';
import { createProjectRoute, createSpaceRoute } from '../creationRoutes.ts';
import { createDiscoveryRoute } from '../discoveryRoute.ts';
import { createSpacesRoute } from '../spacesRoute.ts';
import { createEdgeRoutes } from '../edgeRoutes.ts';
import { createEdgeSearchRoutes } from '../edgeSearchRoutes.ts';
import { createEdgeTokenRoute } from '../edgeTokenRoute.ts';
import { createFeedRoute } from '../feedRoute.ts';
import { createIngestRoute } from '../ingestRoute.ts';
import { createPolicyRoutes } from '../policyRoute.ts';
import { createProjectSettingsRoute } from '../projectSettingsRoute.ts';
import { testTicketKey } from './admissionTicket.ts';
import { stateKeyOf } from '../../oauth/stateCookie.ts';
import { createCredentialRoute } from '../credentialRoute.ts';
import { createJobRoute } from '../jobRoute.ts';
import { createKeyRoutes } from '../keyRoutes.ts';
import { createLogoutRoute } from '../logoutRoute.ts';
import { createDeleteEndUserRoute, createEndUserRoute } from '../endUserRoutes.ts';
import { createPersonRequestRoutes } from '../personRequestRoutes.ts';
import { createErasureRoutes } from '../erasureRoutes.ts';
import { createEdgeIdentityListRoute, createIdentityListRoute } from '../identityListRoute.ts';
import { createIdentityRoutes } from '../identityRoutes.ts';
import { createClosingGrantRoutes } from '../closingGrantRoutes.ts';
import { createTypeRoutes } from '../typeRoutes.ts';
import { createPeopleRoutes } from '../peopleRoutes.ts';
import { createAuthorizationServerRoutes } from '../oauthRoutes.ts';
import { createRequestProofVerifier } from '../requestProof.ts';
import { createRotationRoute } from '../rotationRoute.ts';
import { createSealedIngestRoute } from '../sealedIngestRoute.ts';
import { createSearchRoute } from '../searchRoute.ts';
import { createConversationListRoute } from '../conversationListRoute.ts';
import { createConversationRoute } from '../conversationRoutes.ts';
import { createMaskedHistoryRoute } from '../historyRoutes.ts';
import { createHistoryRoute, createTurnRoute } from '../turnRoute.ts';
import { createRequestListener, startHttpServer, type Answered } from '../server.ts';
import { createSurfaceRoute } from '../surfaceRoute.ts';
import { createToolRoutes } from '../toolRoute.ts';
import { TEST_CHANGE_OWNERS } from '../../repositories/testing/changeOwners.ts';

process.env.TZ = 'UTC';

/** What every use of this process's database throws: the request got as far as a statement. */
class DatabaseReached extends Error {
    constructor() {
        super('the database was reached');
        this.name = 'DatabaseReached';
    }
}

let reached = 0;
let verified = 0;
const reach = (): never => {
    reached += 1;
    throw new DatabaseReached();
};
const database = new Proxy({}, { get: () => reach }) as unknown as DatabaseHandle;
const reader = createSessionReader({ store: { resolve: reach, revoke: reach, rotateKey: reach } });
/** The origin and the instant its proofs hold at, the suite's: never this process's clock. */
const origins = [process.env.BODY_SERVER_ORIGIN as string];
const now = () => Number(process.env.BODY_SERVER_NOW);
const verifyRequestProof = createRequestProofVerifier({ origins, now });
const masker = {
    ingestMask: reach, ingestFingerprint: reach, epochReseal: reach, keyMint: reach, questionMask: reach, turnMask: reach, turnFingerprint: reach, derivedMask: reach, completion: reach, compute: reach, toolMask: reach, planCompute: reach,
    replyRender: reach, releaseAdmit: reach, release: reach, erasureKeepPart: reach, erasureKeep: reach, erasureHandles: reach, erasureRewrite: reach, erasureOthers: reach, erasureReseal: reach, erasureForget: reach,
    identityStep: reach, identityStage: reach, identityClasses: reach, identityArchives: reach, identityUnlinked: reach, identityRuntime: reach, identityList: reach, typeMask: reach,
};
/** The authorization server's provider and its fetch of a client's document: every call reaches the mark too. */
const provider = new Proxy({}, { get: () => reach }) as never;
const ticketKey = testTicketKey();
const authorization = createAuthorizationServerRoutes({
    database, issuer: origins[0] as string, resource: 'https://edge.suite.example/mcp', signIn: provider, userState: provider, fetchMetadata: reach, now, stateKey: stateKeyOf(ticketKey),
});
/** One TEST certificate, its key and its anchor made here and dropped with the process: what the certificates' route is handed. */
const certificates = { certificates: [certify(mintTestAnchor().principal, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: 0, exp: 4_000_000_000 })] };
/** The ingress keys those certify, as the composition reads them: what the sealed routes hold an envelope's kid to. */
const ingress = servedIngressKids(certificates);
const onAnswered = (answered: Answered) => {
    process.stdout.write(`${JSON.stringify({ event: 'answered', status: answered.status, path: answered.path, outcome: answered.outcome ?? null, reached, verified,
        maxRssKiB: process.resourceUsage().maxRSS })}\n`);
};
const core = await startHttpServer(createRequestListener({
    plane: 'core',
    handlers: {
        createSession: createAuthenticationExchange({ database: { db: database as never }, origins, now, terminator: { endSessions: async () => 'ended' }, verifier: {
            verify: async () => { verified += 1; throw new TokenRejected('malformed_token'); },
            admit: async () => { verified += 1; throw new TokenRejected('malformed_token'); },
        } }),
        deleteCurrentSession: createLogoutRoute({ database: { forRequest: reach }, verifyRequestProof, now }),
        rotateClientKey: createRotationRoute({ database: { forRequest: reach }, origins, now }),
        getJob: createJobRoute({ database: { forRequest: reach }, reader, verifyRequestProof, now }),
        getCurrentCredential: createCredentialRoute({ database: { forRequest: reach }, verifyRequestProof, now }),
        getSurface: createSurfaceRoute(null),
        ingestMemory: createSealedIngestRoute({ database: { forRequest: reach }, reader, masker, origins, ingress, now }),
        search: createSearchRoute({
            database: { forRequest: reach }, reader, masker, origins, ingress, now, embed: reach, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary: { of: reach },
        }),
        createConversation: createConversationRoute({ database: { forRequest: reach }, reader, verifyRequestProof, now }),
        listConversations: createConversationListRoute({ database: { forRequest: reach }, reader, verifyRequestProof, now }),
        sendMessage: createTurnRoute({
            database: { forRequest: reach }, reader, masker, origins, ingress, now, embed: reach, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary: { of: reach },
        }),
        readHistory: createHistoryRoute({ database: { forRequest: reach }, reader, masker, origins, ingress, now, vocabulary: { of: reach } }),
        readMaskedHistory: createMaskedHistoryRoute({ database: { forRequest: reach }, reader, verifyRequestProof, now }),
        readChanges: createFeedRoute({ database: { forRequest: reach }, reader, verifyRequestProof, now, ticketKeys: [testTicketKey()], changeOwners: TEST_CHANGE_OWNERS }),
        ...createChatDeletionRoutes({ database: { forRequest: reach }, reader, verifyRequestProof, masker, now }),
        ...createToolRoutes({ database: { forRequest: reach }, reader, masker, origins, ingress, now, embed: reach, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary: { of: reach } }),
        ...createAppRoutes({ database: { forRequest: reach }, verifyRequestProof, now }),
        ...createKeyRoutes({ database: { forRequest: reach }, verifyRequestProof, now, origins }),
        ...createDeletionRoutes({ database: { forRequest: reach }, verifyRequestProof, now, masker }),
        ...createPeopleRoutes({ database: { forRequest: reach }, verifyRequestProof, now }),
        ...createClosingGrantRoutes({ database: { forRequest: reach }, verifyRequestProof, now }),
        ...createTypeRoutes({ database: { forRequest: reach }, verifyRequestProof, now, masker, reader }),
        ...createIdentityRoutes({ database: { forRequest: reach }, verifyRequestProof, now, masker }),
        ...createErasureRoutes({ database: { forRequest: reach }, verifyRequestProof, now, masker, changeOwners: TEST_CHANGE_OWNERS }),
        ...createIdentityListRoute({ database: { forRequest: reach }, verifyRequestProof, now, masker }),
        createEndUser: createEndUserRoute({ database: { forRequest: reach }, verifyRequestProof, now }),
        deleteEndUser: createDeleteEndUserRoute({ database: { forRequest: reach }, verifyRequestProof, now }),
        ...createPersonRequestRoutes({ database: { forRequest: reach }, verifyRequestProof, now }),
        createProject: createProjectRoute({ database: { forRequest: reach }, reader, masker, verifyRequestProof, registrar: null }),
        createSpace: createSpaceRoute({ database: { forRequest: reach }, reader, masker, verifyRequestProof }),
        updateProject: createProjectSettingsRoute({ database: { forRequest: reach }, verifyRequestProof, now }),
        ...createPolicyRoutes({ database: { forRequest: reach }, verifyRequestProof, now }),
        listProjects: createDiscoveryRoute({ database: { forRequest: reach }, reader, verifyRequestProof }),
        listSpaces: createSpacesRoute({ database: { forRequest: reach }, reader, verifyRequestProof }),
        getMaskerCertificates: createMaskerCertificatesRoute({ document: certificates }),
        createEdgeToken: createEdgeTokenRoute({ database: { forRequest: reach }, reader, verifyRequestProof }),
        getAuthorizationServerMetadata: authorization.getAuthorizationServerMetadata,
        oauthAuthorize: authorization.oauthAuthorize,
        oauthCallback: authorization.oauthCallback,
        oauthConsent: authorization.oauthConsent,
        oauthToken: authorization.oauthToken,
    },
    onAnswered,
}), { port: 0 });
const edge = createEdgeRoutes({ database: { forRequest: reach }, ticketKey, now });
const edgeSearch = createEdgeSearchRoutes({
    database: { forRequest: reach }, ticketKey, now, embed: reach, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary: { of: reach }, masker,
});
const internalListener = createRequestListener({
    plane: 'internal',
    handlers: {
        internalIngestMasked: createIngestRoute({ database: { forRequest: reach }, ticketKey }),
        internalEdgeAdmit: edge.internalEdgeAdmit,
        internalEdgeGetJob: edge.internalEdgeGetJob,
        internalEdgeCredential: edge.internalEdgeCredential,
        internalEdgeListSpaces: edge.internalEdgeListSpaces,
        internalEdgeAdmitSearch: edgeSearch.internalEdgeAdmitSearch,
        internalEdgeSearch: edgeSearch.internalEdgeSearch,
        ...createEdgeIdentityListRoute({ database: { forRequest: reach }, now }),
    },
    onAnswered,
});
const internal = await startHttpServer(internalListener, { port: 0 });
// The masked ingest takes the masker's identity on mTLS alone: the listener again on its channel, and a certificate of the masker's
// for the suite, TEST material made here and held by the two processes for the test.
const authority = testAuthority();
const channel = await startHttpServer(internalListener, { port: 0, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
process.stdout.write(`${JSON.stringify({ event: 'ready', url: core.url, internalUrl: internal.url, channelUrl: channel.url, ca: authority.ca, masker: authority.issue(SERVICE_IDENTITY.masker),
    maxRssKiB: process.resourceUsage().maxRSS })}\n`);
process.on('SIGTERM', () => { void Promise.all([core.close(), internal.close(), channel.close()]).then(() => process.exit(0)); });
