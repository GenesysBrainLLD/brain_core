// The sealed ingest whole: the core's real boundary with a surface of its own, of the operations it serves alone, as a listener needs a handler for
// each one of its plane; the masker's real server on mTLS, in this process, on the NER's double and fresh TEST material; the client's own package
// sealing and signing; and a scratch database with the delivered schema, reached through the relay and the server's statement log the suites count
// on (services/core/src/http/testing/harness.ts). One clock for all three, the harness's. The wraps are minted by the masker and stored by the
// core's repository, as a project's and a Space's creation store them.
//
// TEST MATERIAL ONLY: every key and certificate is made by a call and held in the suite's memory.

import type { ReleasePort } from '../../../services/masker/src/model/port.ts';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { compileAnchor, memoryAnchorState, verifyCertificate, type Use } from '../../../packages/anchor/src/index.ts';
import { mintTestAnchor, type TestAnchor } from '../../../packages/anchor/src/testing/testAnchor.ts';
import { envelopeProof, generateReplyKey, importClientKey, openReply, requestProof, sealEnvelope, type EnvelopeRequest, type IngressKey, type KeyHeld, type PublicKeyJwk } from '../../../packages/client/src/index.ts';
import { rendered } from '../../../packages/client/src/rendering.ts';
import {
    SERVICE_IDENTITY, copiedTags, inClientForm, payloadTexts, type CompletionAnswer, type CompletionRequest, type ComputeAnswer, type ComputeRequest, type EpochResealRequest, type IngestFingerprintRequest,
    type IngestMaskAnswer, type IngestMaskRequest, type PlanComputeAnswer, type PlanComputeRequest, type QuestionMaskAnswer, type QuestionMaskRequest, type ReplyRenderAnswer,
    type TurnMaskAnswer, type TurnMaskRequest,
    HISTORY_RENDERED, type HistoryRenderRequest, type ReplyRenderRequest, type ToolRenderRequest, type ToolMaskAnswer, type ToolMaskRequest, type IdentityStepAnswer, type IdentityStepRequest, type ReleaseAdmitAnswer, type ReleaseAdmitRequest,
    type ReleaseAnswer, type ReleaseRequest,
    type IdentityStageRequest, type IdentityArchivesRequest, type ErasureResealRequest, type ErasureForgetRequest,
} from '../../../packages/masker-wire/src/index.ts';
import type { StatementPolicy } from '../../../packages/db/src/index.ts';
import { testAuthority } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { ENVELOPE_SKEW_SECONDS } from '../../../packages/seal/src/index.ts';
import { BOUNDARY_CODES, SURFACE } from '../../../packages/surface/src/index.ts';
import { createCredentialLimiter, type LimitClass, type Limit } from '../../../services/core/src/http/credentialLimits.ts';
import { servedIngressKids } from '../../../services/core/src/http/certificatesRoute.ts';
import { createIdentityListRoute } from '../../../services/core/src/http/identityListRoute.ts';
import { createIdentityRoutes } from '../../../services/core/src/http/identityRoutes.ts';
import { REQUEST_PROOF_HEADER, createRequestProofVerifier } from '../../../services/core/src/http/requestProof.ts';
import { createSealedIngestRoute } from '../../../services/core/src/http/sealedIngestRoute.ts';
import { createTypeRoutes } from '../../../services/core/src/http/typeRoutes.ts';
import { createSearchRoute, type SearchRouteOptions } from '../../../services/core/src/http/searchRoute.ts';
import { createChatDeletionRoutes } from '../../../services/core/src/http/chatDeletionRoutes.ts';
import { createConversationRoute } from '../../../services/core/src/http/conversationRoutes.ts';
import { createMaskedHistoryRoute } from '../../../services/core/src/http/historyRoutes.ts';
import { createHistoryRoute, createTurnRoute } from '../../../services/core/src/http/turnRoute.ts';
import { createToolRoutes } from '../../../services/core/src/http/toolRoute.ts';
import { OPENED_TOOL_NAMES, toolOperationId, type OpenedToolName } from '../../../packages/masker-wire/src/tools.ts';
import type { ComputationTool } from '../../../services/core/src/answer/serve.ts';
import { EMBEDDING_SPACE_STAMP } from '../../../services/core/src/embedding/space.ts';
import { vectorOf } from '../../../services/core/src/embedding/testing/transport.ts';
import { EMBEDDING_DIMENSIONS } from '../../../services/core/src/schema/columns.ts';
import { createRequestListener, startHttpServer, type Answered, type StartedServer } from '../../../services/core/src/http/server.ts';
import { CONFIGURED_ORIGINS, HARNESS_PROCESS_STARTED_MS, ORIGIN, rows, startHarness, type Harness } from '../../../services/core/src/http/testing/harness.ts';
import { syntheticSurface } from '../../../services/core/src/http/testing/syntheticSurface.ts';
import { MaskerRefused, createMaskerChannel, type MaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { insertEpochWrap, insertRootWrap } from '../../../services/core/src/repositories/enclaveWraps.ts';
import { projectIdOf, spaceIdOf } from '../../../packages/seal/src/testing/ids.ts';
import { PostgresSessionStore } from '../../../services/core/src/repositories/authenticationSessions.ts';
import { apiKeyWorld, type KeySpec, type WrittenKey } from '../../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { createViewVocabularyCache } from '../../../services/core/src/search/readerView.ts';
import { createSessionReader } from '../../../services/core/src/session/sessions.ts';
import { manualScheduler, storeOf, testMaterial, DAY_S, type Material } from '../../../services/masker/src/custody/testing/material.ts';
import type { Random } from '../../../services/masker/src/codec/gbc1.ts';
import { rotateEpochByHand } from '../../../services/masker/src/custody/testing/rotation.ts';
import type { MintedWrap } from '../../../services/masker/src/custody/types.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble, type NerDoubleCall, type NerDoubleOptions } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import { httpRelay, tlsRelay } from './relays.ts';
import type { WorldRelays } from './twoWorlds.ts';
import { startWorldWorker, type WorldWorker, type WorldWorkerOptions } from './worker.ts';
import type { NerPort } from '../../../services/masker/src/ner/port.ts';
import type { JudgePort } from '../../../services/masker/src/judge/port.ts';
import type { DeadlineTimer } from '../../../services/masker/src/server/scheduler.ts';
import { startMaskerServer, type StartedMasker } from '../../../services/masker/src/server/server.ts';
import { chatOn } from '../../../services/masker/src/model/chat.ts';
import { openRootHeld } from '../../../services/masker/src/calls/wraps.ts';
import type { NameType } from '../../../services/masker/src/entities.ts';
import { identify } from '../../../services/masker/src/tags/identity.ts';
import { forgetTagKeys } from '../../../services/masker/src/tags/keys.ts';
import type { TagKeys } from '../../../services/masker/src/tags/keys.ts';
import { canonicalName } from '../../../services/masker/src/tags/normalize.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../../packages/model-client/src/testing/transport.ts';
import { holdsNeedle } from './needles.ts';

export const PROJECT = projectIdOf('prj');
export const SPACE = spaceIdOf('default');
export const SUBJECT = 'member';
export const TARGET = `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`;
/** The search's path, the project's: its Spaces are in the envelope and its sealed payload. */
export const SEARCH_TARGET = `/v1/projects/${PROJECT}/search`;
/** An opened tool's path, the project's, as the search's. */
/** Where a conversation of the world's Space is created, and where its turns are posted. */
export const CONVERSATIONS_TARGET = `/v1/projects/${PROJECT}/spaces/${SPACE}/conversations`;
export const turnTarget = (conversationId: string): string => `${CONVERSATIONS_TARGET}/${conversationId}/messages`;
export const toolTarget = (tool: OpenedToolName): string => `/v1/projects/${PROJECT}/tools/${tool.replaceAll('_', '-')}`;

/** A new memory id of a client's form, as the product's client mints one: 16 random bytes, the reserved form's bit cleared. */
export const newMemoryId = (): string => inClientForm(randomBytes(16).toString('hex'));

/** The operations as the surface declares them, on the core's plane: the boundary reads their paths and their parameters off this. */
const SURFACE_OF_THE_SUITE = syntheticSurface([{
    operationId: 'ingestMemory', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/memories',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }],
}, {
    operationId: 'search', method: 'POST', path: '/v1/projects/{projectId}/search', parameters: [{ name: 'projectId', in: 'path' }],
}, {
    operationId: 'createConversation', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }],
}, {
    operationId: 'sendMessage', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }, { name: 'conversationId', in: 'path' }],
}, {
    operationId: 'readHistory', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }, { name: 'conversationId', in: 'path' }],
}, {
    operationId: 'deleteConversation', method: 'DELETE', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }, { name: 'conversationId', in: 'path' }],
}, {
    operationId: 'deleteMessage', method: 'DELETE', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }, { name: 'conversationId', in: 'path' }, { name: 'messageId', in: 'path' }],
}, {
    operationId: 'forgetFacts', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }, { name: 'conversationId', in: 'path' }, { name: 'messageId', in: 'path' }],
}, {
    operationId: 'readMaskedHistory', method: 'POST', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'spaceId', in: 'path' }, { name: 'conversationId', in: 'path' }, { name: 'limit', in: 'query' }, { name: 'cursor', in: 'query' }],
}, ...OPENED_TOOL_NAMES.map((tool) => ({
    operationId: toolOperationId(tool), method: 'POST', path: `/v1/projects/{projectId}/tools/${tool.replaceAll('_', '-')}`, parameters: [{ name: 'projectId', in: 'path' as const }],
})), {
    operationId: 'listIdentities', method: 'POST', path: '/v1/projects/{projectId}/identity-lists',
    parameters: [{ name: 'projectId', in: 'path' }, { name: 'limit', in: 'query' }, { name: 'cursor', in: 'query' }],
}, ...(['linkIdentities', 'vetoIdentities'] as const).map((operationId) => ({
    operationId, method: 'POST', path: `/v1/projects/{projectId}/identity-${operationId === 'linkIdentities' ? 'links' : 'vetoes'}`, parameters: [{ name: 'projectId', in: 'path' as const }],
})), {
    operationId: 'declareType', method: 'POST', path: '/v1/projects/{projectId}/types', parameters: [{ name: 'projectId', in: 'path' }],
}, {
    operationId: 'closeType', method: 'POST', path: '/v1/projects/{projectId}/types/{typeId}/state', parameters: [{ name: 'projectId', in: 'path' }, { name: 'typeId', in: 'path' }],
}, {
    operationId: 'listTypes', method: 'GET', path: '/v1/projects/{projectId}/types', parameters: [{ name: 'projectId', in: 'path' }, { name: 'limit', in: 'query' }, { name: 'cursor', in: 'query' }],
}]);

/** The codes an operation declares: a refusal of its route is one of them or one of the boundary's. */
const declaredErrors = (operationId: string): readonly string[] =>
    (SURFACE.operations.find((o) => o.operationId === operationId) as unknown as { readonly 'x-gb-errors': readonly string[] })['x-gb-errors'];
const DECLARED_ERRORS = declaredErrors('ingestMemory');
const SEARCH_ERRORS = declaredErrors('search');
/** An operation's id and its declared codes, by the path the suite posts to. */
const DECLARED_BY_TARGET = new Map<string, readonly [string, readonly string[]]>([
    [SEARCH_TARGET, ['search', SEARCH_ERRORS]], ...OPENED_TOOL_NAMES.map((tool) => [toolTarget(tool), [toolOperationId(tool), declaredErrors(toolOperationId(tool))]] as const),
]);
/** A turn's operation and codes, whatever its conversation; its masked history's, by the path's end. */
const TURN_DECLARED: readonly [string, readonly string[]] = ['sendMessage', declaredErrors('sendMessage')];
const MASKED_HISTORY_DECLARED: readonly [string, readonly string[]] = ['readMaskedHistory', declaredErrors('readMaskedHistory')];
const HISTORY_DECLARED: readonly [string, readonly string[]] = ['readHistory', declaredErrors('readHistory')];
const DELETION_DECLARED: readonly [string, readonly string[]] = ['deleteConversation', declaredErrors('deleteConversation')];
const MESSAGE_DELETION_DECLARED: readonly [string, readonly string[]] = ['deleteMessage', declaredErrors('deleteMessage')];
const FORGETTING_DECLARED: readonly [string, readonly string[]] = ['forgetFacts', declaredErrors('forgetFacts')];
const conversationDeclared = (path: string, method: string) => (method === 'DELETE' ? (path.includes('/messages/') ? MESSAGE_DELETION_DECLARED : DELETION_DECLARED)
    : path.endsWith('/history/masked') ? MASKED_HISTORY_DECLARED : path.endsWith('/history') ? HISTORY_DECLARED : path.endsWith('/forget') ? FORGETTING_DECLARED : TURN_DECLARED);
const declaredAt = (target: string, method = 'POST'): readonly [string, readonly string[]] => DECLARED_BY_TARGET.get(target)
    ?? (target.startsWith(`${CONVERSATIONS_TARGET}/`) ? conversationDeclared(target.split('?')[0]!, method) : ['ingestMemory', DECLARED_ERRORS]);

export type MaskerHooks = {
    /** Before the route's first statement: a suite that spends the request's time there, on the boundary's clock. */
    beforeFacts?: () => void;
    /** Before a call goes to the masker: the request as it will go, what a core in error would change. */
    beforeMask?: (request: IngestMaskRequest) => IngestMaskRequest;
    beforeFingerprint?: (request: IngestFingerprintRequest) => IngestFingerprintRequest;
    /** What the masker answered, as the route reads it: a masker under a profile that leaves names in clear, or one in error. */
    answered?: (answer: IngestMaskAnswer) => IngestMaskAnswer;
    /** What the masker answered, for a suite that acts on it: a namespace taken between the two statements. */
    onMasked?: (answer: IngestMaskAnswer) => Promise<void>;
    /** Once the masker has answered, before the route goes on: a rotation between the route's two statements. */
    afterMask?: () => Promise<void>;
    /** A question's call as the core made it and the masker answered it: what the search handed and got back. */
    onQuestion?: (request: QuestionMaskRequest, answer: QuestionMaskAnswer) => void | Promise<void>;
    /** Before a question's call goes to the masker: the request as it will go, what a measurement changes (an empty vocabulary). */
    beforeQuestion?: (request: QuestionMaskRequest) => QuestionMaskRequest;
    /** A turn's call as the core made it and the masker answered it, and before it goes: what a turn handed, got back, and a lesson changes. */
    onTurn?: (request: TurnMaskRequest, answer: TurnMaskAnswer) => void | Promise<void>;
    beforeTurn?: (request: TurnMaskRequest) => TurnMaskRequest;
    /** Before the fingerprint of a turn asked again goes to the masker: a masker gone. */
    beforeTurnFingerprint?: () => void;
    /** Before an answer's completion goes to the masker: the request as it will go, what a measurement records or a core in error changes. */
    beforeCompletion?: (request: CompletionRequest) => CompletionRequest;
    /** The signal a completion's call to the masker goes with: a suite that abandons it, as a core whose request was left does. */
    completionSignal?: (signal: AbortSignal) => AbortSignal;
    /** A completion as the core sent it and the masker answered it: what the core composed and read back of the model's step. */
    onCompletion?: (request: CompletionRequest, answer: CompletionAnswer) => void | Promise<void>;
    /** A computation as the core asked it and the masker answered it: its sealed result and the request it answered. */
    onComputed?: (request: ComputeRequest, answer: ComputeAnswer) => void;
    /** An opened tool's call as the core sent it to the masker and the masker handed it back masked: what the core runs the tool on. */
    onTool?: (request: ToolMaskRequest, answer: ToolMaskAnswer) => void | Promise<void>;
    /** What the masker handed back of a tool's call, as the route reads it: a masker in error. */
    toolAnswered?: (answer: ToolMaskAnswer) => ToolMaskAnswer;
    /** Before a plan's computation goes to the masker: the request as it will go, what a core in error would change. */
    beforePlan?: (request: PlanComputeRequest) => PlanComputeRequest;
    /** A plan's computation as the core asked it and the masker answered it. */
    onPlan?: (request: PlanComputeRequest, answer: PlanComputeAnswer) => void;
    /** Before a rendering goes to the masker: the request as it will go, what a core in error would change. */
    beforeRender?: (request: ReplyRenderRequest) => ReplyRenderRequest;
    /** A rendering as the core asked it and the masker sealed it: what the core relays. */
    onRendered?: (request: ReplyRenderRequest, answer: ReplyRenderAnswer) => void;
    /** Before a history's page goes to the masker to render: the request as it will go, what a core in error would change. */
    beforeHistoryRender?: (request: HistoryRenderRequest) => HistoryRenderRequest;
    /** A history's page as the core asked it rendered and the masker sealed it. */
    onHistoryRendered?: (request: HistoryRenderRequest, answer: ReplyRenderAnswer) => void;
    /** An opened tool's reply's rendering, as the core sends it: what is given goes in its place. */
    beforeToolRender?: (request: ToolRenderRequest) => ToolRenderRequest;
    /** An opened tool's reply rendered, with its answer. */
    onToolRendered?: (request: ToolRenderRequest, answer: ReplyRenderAnswer) => void;
    /** A release's admission as the core asked it and the masker answered it: the tags the core writes its audit line of. */
    onAdmitted?: (request: ReleaseAdmitRequest, answer: ReleaseAdmitAnswer) => void | Promise<void>;
    /** Before a release goes to the masker: the request as it will go, what a core in error would change. */
    beforeRelease?: (request: ReleaseRequest) => ReleaseRequest;
    /** The signal a release's call to the masker goes with: a suite that abandons it, as a core whose request was left does. */
    releaseSignal?: (signal: AbortSignal) => AbortSignal;
    /** A release as the core sent it and the masker sealed it: what the core relays and cannot open. */
    onReleased?: (request: ReleaseRequest, answer: ReleaseAnswer) => void;
    /** What the masker answered of a release, as the core reads it: a masker in error. */
    releaseAnswered?: (answer: ReleaseAnswer) => ReleaseAnswer;
    /** Once the masker has resealed, before the worker commits: a rotation that comes again. */
    afterReseal?: (request: EpochResealRequest) => Promise<void>;
    /** A slice of an identity step as the runner asked it and the masker answered it: what the bench counts the step's work by. */
    onSlice?: (request: IdentityStepRequest, answer: IdentityStepAnswer) => void;
    /** Before a part of a slice's inputs goes to the masker, and before an erasure's archives, reseals and forget do: where a lesson holds them. */
    beforeStage?: (request: IdentityStageRequest) => Promise<void>;
    /** A part as the masker answered it: the parts it holds, or the refusal's code. */
    onStaged?: (request: IdentityStageRequest, answer: { readonly held: number } | { readonly refusal: string }) => void;
    beforeArchives?: (request: IdentityArchivesRequest) => Promise<void>;
    beforeErasureForget?: (request: ErasureForgetRequest) => Promise<void>;
};

/**
 * A Space of a world's project beside its own, its epoch minted by the world's masker and stored by the core as its creation stores them,
 * and its members: a world's sealed one, or the edge's, of the project given.
 */
export async function spaceOf(world: Pick<SealedWorld, 'h' | 'masker'>, name: string, members: readonly string[], projectId: string = PROJECT): Promise<string> {
    const space = spaceIdOf(name);
    await rows(world.h).space(projectId, space);
    const wrap = world.masker.custody.mintSpaceEpochKey(projectId, space);
    await insertEpochWrap(world.h.database.db, { projectId, clusterId: space, epoch: wrap.counter, keyId: wrap.kid, ciphertext: wrap.blob });
    for (const subject of members) await rows(world.h).member(projectId, space, subject);
    return space;
}

export type SealedWorld = {
    readonly h: Harness;
    readonly masker: StartedMasker;
    readonly material: Material;
    readonly anchor: TestAnchor;
    readonly ner: NerPort & { readonly calls: NerDoubleCall[] };
    readonly server: StartedServer;
    readonly channel: MaskerChannel;
    readonly hooks: MaskerHooks;
    /** The masker's deadline timer, the suite's to fire: armed at each call's budget, from its turn. */
    readonly maskerTimer: MaskerTimer;
    /** The calls the core made to the masker, by their name. */
    readonly calls: {
        mask: number; fingerprint: number; reseal: number; mint: number; derived: number; typed: number; completion: number; question: number; turn: number; turnFingerprint: number; compute: number;
        tool: number; plan: number; render: number; admit: number; release: number;
    };
    /** The masker's reply-signing key a client takes from its certificates, by kid: what opens a rendering's head; none for another kid. */
    readonly signingKey: (kid: string) => Promise<PublicKeyJwk | null>;
    /** The chat model's double the masker's completions call, the answer's and the agent's steps': its calls, and the script that answers them. */
    readonly model: { readonly attempts: Attempt[]; script: ((attempt: Attempt) => Outcome | undefined) | null; during: (() => Promise<void>) | null };
    /** Every text the search's vectors were asked for, in order: the questions' and the agents' searches', masked. */
    readonly embedded: string[];
    /** The budget the route gave each call to the masker, in order: the masking's and the fingerprint's. */
    readonly budgets: ReadonlyArray<number | undefined>;
    /** The budget each ingest's call to the masker named its route's full one in, as the core sent it: what a page's own work is weighed against. */
    readonly fullBudgets: ReadonlyArray<number | undefined>;
    readonly maskerLines: string[];
    /** The relays a world keeps the exchanges of, where a lesson asked for them: between the core and the masker, before the core's listener. */
    readonly relays: WorldRelays | null;
    readonly answers: Answered[];
    readonly ingress: IngressKey;
    /** The Space's epoch key in service, as the masker minted it and the suite rotated it. */
    epochWrap(): MintedWrap;
    /** The honest client's session and key. */
    signIn(subject?: string): Promise<{ readonly bearer: string; readonly key: KeyHeld }>;
    /**
     * An API key of an app of this world's project, for its Space, held by the project's owner, as a key's issuance writes one
     * (services/core/src/repositories/testing/apiKeyWorld.ts), made now on the world's clock: its bearer and the client's key it binds,
     * which signs its envelopes' proofs, in the form `ingest` takes a session's. A spec's members over the honest ones.
     */
    issueKey(over?: Partial<Omit<KeySpec, 'projectId' | 'createdAt'>>): Promise<{ readonly bearer: string; readonly key: KeyHeld; readonly written: WrittenKey }>;
    /** A new app of this world's project, for a key of another app than the one issueKey's keys are of by default. */
    newApp(): Promise<string>;
    /** An end user of an app of this world's project, her row written: of the app issueKey's keys are of, unless another is named. */
    endUser(appId?: string): Promise<string>;
    /** An envelope of this world, its members over the honest ones. */
    seal(bearer: string, payload: unknown, over?: Partial<EnvelopeRequest>): Promise<string>;
    /** A request on the sealed route, as it comes off the wire: its answer whole, the code a refusal says held to the declared ones. */
    post(request: { readonly bearer: string | null; readonly envelope: string; readonly proof?: string | null; readonly idempotencyKey?: string | null; readonly headers?: Record<string, string>; readonly target?: string; readonly key?: KeyHeld; readonly endUser?: string }): Promise<SealedAnswer>;
    /**
     * A search sealed by `asker` for the masker and posted, 200 asserted, its reply opened under the request's reply key and its values put
     * beside its tags by the client's own package: the body as it came, the plaintext opened, the result rendered, the route's outcome.
     */
    searched(asker: { readonly bearer: string; readonly key: KeyHeld }, payload: Readonly<Record<string, unknown>>, consent?: 'masked' | 'clear'): Promise<{
        readonly body: string; readonly plaintext: string; readonly result: unknown; readonly outcome: Record<string, unknown>;
    }>;
    /**
     * A conversation of the world's Space deleted through its route by `asker`, or its turn `message`, its request proof over the request: its
     * status, its body and the route's outcome; a refusal held to the codes the operation declares.
     */
    deleted(asker: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string, over?: { readonly endUser?: string; readonly message?: string }): Promise<{
        readonly status: number; readonly body: Record<string, unknown>; readonly outcome: Record<string, unknown> | undefined;
    }>;
    /**
     * What the answer to the turn `message` proposed forgotten, `ids` of it, confirmed through its route by `asker`, its request proof over the
     * request and its body: its status, its body and the route's outcome; a refusal held to the codes the operation declares.
     */
    forgot(asker: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string, message: string, ids: readonly string[], over?: { readonly endUser?: string }): Promise<{
        readonly status: number; readonly body: Record<string, unknown>; readonly outcome: Record<string, unknown> | undefined;
    }>;
    /** A conversation of the world's Space created through its route by `asker`, 201 asserted: its id. */
    conversation(asker: { readonly bearer: string; readonly key: KeyHeld }, choices?: { readonly private?: boolean; readonly offRecord?: boolean }, endUser?: string): Promise<string>;
    /**
     * A turn sealed by `asker` for the masker and posted to its conversation: the answer, and where it is 200 the reply opened under the
     * request's reply key, and its values put beside its tags by the client's own package, none where it refuses the frame. Its id, its key
     * and what it wants the honest ones unless given.
     */
    chatted(asker: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string, payload: Readonly<Record<string, unknown>>, over?: TurnOver): Promise<{
        readonly answer: SealedAnswer; readonly message: string; readonly idempotencyKey: string; readonly result: Record<string, unknown> | null; readonly rendered: unknown;
    }>;
    /**
     * A page of a conversation's masked history asked by `asker`, its request proof over its query and the body's reply key: the answer, and
     * where it is 200 the reply opened under that key, its page.
     */
    maskedHistory(asker: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string, over?: HistoryOver): Promise<{
        readonly status: number; readonly body: Record<string, unknown>; readonly outcome: Record<string, unknown> | undefined; readonly page: HistoryPage | null;
    }>;
    /**
     * A page of a conversation's history asked by `asker` under a history's envelope, in clear unless said, its envelope's members the honest
     * ones unless given: the answer, and where it is 200 the reply opened under its reply key, its page, and its values put beside its tags
     * by the client's own package, none where it refuses.
     */
    history(asker: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string, over?: HistoryOver & { readonly consent?: 'masked' | 'clear'; readonly envelope?: Partial<EnvelopeRequest> }): Promise<{
        readonly answer: SealedAnswer; readonly page: HistoryPage | null; readonly rendered: HistoryPage | null; readonly refused?: string;
    }>;
    /**
     * A JSON body posted at the door to `target` by `bearer`, its request proof over the body (gb-request-proof), an Idempotency-Key where
     * one is given: its status, its body as it came, and the proof, which a reply's opening reads.
     */
    proven(bearer: string, target: string, body: Readonly<Record<string, unknown>>, idempotencyKey?: string): Promise<{ readonly status: number; readonly text: string; readonly proof: string }>;
    /** An honest ingest, sealed, signed and posted: under a session, or a key and the end user it names. */
    ingest(session: { readonly bearer: string; readonly key: KeyHeld }, content: string, over?: { readonly memoryId?: string; readonly idempotencyKey?: string; readonly iat?: number; readonly provenance?: unknown; readonly endUser?: string; readonly publishToSpace?: boolean; readonly documentPage?: string; readonly speaker?: string; readonly source?: string; readonly zone?: unknown; readonly replaces?: unknown;
        /** The document GB-Replaces names, the payload's as the SDKs send it unless a lesson names another, or none (null). */
        readonly replacesHeader?: string | null;
        /** The Space it writes in, the world's own unless a lesson names another of its project. */
        readonly space?: string;
        /**
         * A typed write's type and records, in place of the content, which is then not sent; its header's selector the type's unless a lesson
         * names another, or none (null).
         */
        readonly typed?: { readonly type: { readonly id: string; readonly version: number }; readonly records: readonly unknown[]; readonly selector?: string | null };
        /** The tags its header declares it copies: its payload's, as the SDKs read them, unless a lesson names others, or none (null). */
        readonly copies?: readonly string[] | null }): Promise<SealedAnswer & { readonly memoryId: string; readonly idempotencyKey: string }>;
    /** The Space rotated by hand on the real tables: a new key's wrap, the one in service retired as purpose 4, the epoch moved. */
    rotate(): Promise<number>;
    worker(t: TestContext, options?: WorldWorkerOptions): Promise<WorldWorker>;
    /** Every place the core keeps or says something, with `needle` in it (holdsNeedle): the rows of every table of its schema (a vector's floats aside), the jobs among them, the core's lines, the masker's, and the answers. */
    holding(needle: string): Promise<string[]>;
    /** What `holding` reads, as text: each table of the core's schema by name, its rows as JSON (a vector's floats aside), the core's lines, the masker's, the answers. */
    everything(): Promise<{ readonly tables: ReadonlyMap<string, string>; readonly coreLines: string; readonly maskerLines: string; readonly answers: string }>;
    /** The id of the identity the masker mints for a name's surface under this world's root, as a tag carries it: one canonical, one id, whatever the write. */
    identityOfName(type: NameType, surface: string): string;
    /**
     * The tag keys of this world's root, as the masker opens them for a masking: TEST material, the caller's to scrub. A reading that masks
     * a page again beside the route keys its identities under them, so that the identities the route knew are the same ids there
     * (tools/masking-benchmark/documents.real.ts).
     */
    rootKeys(): TagKeys;
};

/** What a lesson's turn sets over the honest one: its id, its key, what it wants, its consent, its end user, its envelope's members. */
export type TurnOver = {
    readonly message?: string; readonly idempotencyKey?: string; readonly want?: 'rows' | 'answer' | 'reason'; readonly consent?: 'masked' | 'clear'; readonly endUser?: string;
    /** The private fact its asker's gesture publishes, by its id: its envelope's pub. */
    readonly publish?: string;
    /** Its speaker's zone, minutes east of UTC: its envelope's zone. */
    readonly zone?: number;
    readonly envelope?: Partial<EnvelopeRequest>;
};

/** What a history's page asks beside its conversation: its size and its cursor, the query's; the end user a key names. */
export type HistoryOver = { readonly limit?: number; readonly cursor?: string; readonly endUser?: string };

/** A history's page as its reply's plaintext holds it (MaskedMessagePage). */
export type HistoryPage = { readonly data: ReadonlyArray<Record<string, unknown>>; readonly nextCursor: string | null; readonly presentation?: Record<string, unknown> };

export type SealedAnswer = {
    readonly status: number; readonly headers: Headers;
    readonly body: {
        readonly code?: string; readonly detail?: string; readonly action?: string; readonly nextStep?: string; readonly retryable?: boolean; readonly issues?: ReadonlyArray<{ readonly path: string; readonly code: string }>;
        readonly jobId?: string; readonly state?: string; readonly repeated?: boolean; readonly currentEpoch?: number; readonly documentId?: string; readonly version?: number;
        readonly replacement?: string;
    };
    readonly outcome: Answered['outcome'] | undefined;
};

/** The certified key of `use` among a masker's certificates, as a client reads them: the one its anchor's verifier returns, or the refusal. */
export function certifiedKey(anchor: TestAnchor, certificates: readonly string[], use: Use, now: number): IngressKey {
    const compiled = compileAnchor(anchor.spec);
    const state = memoryAnchorState();
    let refusal: unknown = new Error('no certificate');
    for (const certificate of certificates) {
        try {
            const key = verifyCertificate(compiled, state, certificate, { env: 'dev', use, now });
            return { kid: key.kid, jwk: key.pub as PublicKeyJwk };
        } catch (error) {
            refusal = error;
        }
    }
    throw refusal;
}

/** A timer the suite fires: what the masker's server arms for each call, its milliseconds read. */
export type MaskerTimer = DeadlineTimer & { readonly armed: () => readonly number[]; readonly whenArmed: (n: number) => Promise<void>; fireNewest(): void };

function maskerTimer(): MaskerTimer {
    const armed = new Map<object, { readonly ms: number; readonly fire: () => void }>();
    const waiting: Array<() => void> = [];
    const timer = ((ms: number, fire: () => void) => {
        const key = {};
        armed.set(key, { ms, fire });
        for (const resolve of waiting.splice(0)) resolve();
        return () => { armed.delete(key); };
    }) as DeadlineTimer & { armed: () => readonly number[]; whenArmed: (n: number) => Promise<void>; fireNewest(): void };
    timer.armed = () => [...armed.values()].map((entry) => entry.ms);
    timer.whenArmed = async (n) => { while (armed.size < n) await new Promise<void>((resolve) => { waiting.push(resolve); }); };
    timer.fireNewest = () => {
        const [key, entry] = [...armed].at(-1)!;
        armed.delete(key);
        entry.fire();
    };
    return timer;
}

/** A NerPort with its calls recorded as the double records them: what a world takes in place of the double. */
function recorded(port: NerPort): NerPort & { readonly calls: NerDoubleCall[] } {
    const calls: NerDoubleCall[] = [];
    return {
        calls, identity: port.identity, maxChars: port.maxChars,
        detect: (texts, signal) => { calls.push({ kind: 'detect', texts: [...texts] }); return port.detect(texts, signal); },
    };
}

/**
 * The world, on the NER's double unless `ner` names another port: the masking benchmark gives it the real runtime's adapter, so that
 * a document goes through the client, the boundary, the masker's server and the worker on the real model (tools/masking-benchmark/).
 * `statements`, the core's client's policy where a lesson changes it.
 */
export async function sealedWorld(t: TestContext, options: {
    readonly double?: NerDoubleOptions; readonly ner?: NerPort; readonly epochs?: number; readonly turns?: { readonly atOnce: number; readonly waiting: number };
    /** The identity step's judge: the masker's double, which reads every pair apart and proposes nothing, unless given. */
    readonly judge?: JudgePort;
    readonly limits?: Readonly<Record<LimitClass, Limit>>; readonly statements?: Partial<StatementPolicy>;
    /** The search's vectors, the question's and the agent's searches': vectorOf's, the worker's double's, unless given. */
    readonly embed?: SearchRouteOptions['embed'];
    /** The computation's tool the agent calls: the core's own (services/core/src/answer/private.ts) on the masker's compute, unless given. */
    readonly computation?: ComputationTool;
    /** The masker's source of keys, nonces and namespaces: the platform's unless a lesson fixes it. */
    readonly random?: Random;
    /** The masker's durations -- its lines', a slice's model time -- on the harness's clock, which steps two worlds alike; the machine's unless. */
    readonly harnessDurations?: boolean;
    /** Relays that keep every exchange as written, between the core and the masker and before the core's listener: none unless asked. */
    readonly relays?: boolean;
    /** The release's destination the masker shows a search's marked names to (services/masker/src/model/port.ts): none configured unless given. */
    readonly release?: ReleasePort;
} = {}): Promise<SealedWorld> {
    const h = await startHarness({ relay: { holding: 'cancel' }, ...(options.statements === undefined ? {} : { statements: options.statements }) });
    const closers: Array<() => Promise<unknown>> = [() => h.close()];
    t.after(async () => { for (const close of closers.reverse()) await close(); });
    const w = rows(h);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, SPACE);
    await w.member(PROJECT, SPACE, SUBJECT);
    const nowS = () => Math.floor(h.clock.now() / 1000);
    const anchor = mintTestAnchor();
    const startedAt = nowS();
    const material = testMaterial(anchor, { terms: (key) => (key.state === 'in_service' ? { nbf: startedAt - DAY_S, exp: startedAt + 90 * DAY_S } : null) });
    const authority = testAuthority();
    const ner = options.ner === undefined ? nerDouble(options.double ?? {}) : recorded(options.ner);
    const maskerLines: string[] = [];
    const masked = maskerTimer();
    // The chat model's double the masker's completions call, each call answered by the lesson's script; none scripted, refused, so that a
    // call no lesson expects fails it; and what a lesson does while the model runs, awaited before each call: a page replaced meanwhile.
    const scripted = providerDouble((attempt) => model.script?.(attempt));
    const double: typeof scripted = {
        ...scripted,
        async chat(request, chatOptions) {
            if (model.during !== null) await model.during();
            return scripted.chat(request, chatOptions);
        },
    };
    const model: SealedWorld['model'] = { attempts: scripted.attempts, script: null, during: null };
    const masker = await startMaskerServer({
        store: storeOf(material.text), anchor: anchor.spec, clock: h.clock.now, scheduler: manualScheduler(), ner, judge: options.judge ?? judgeDouble(), port: 0, timer: masked,
        chat: chatOn(double, TEST_LINEUP, CACHE_ON_NO_FAST),
        ...(options.release === undefined ? {} : { release: options.release }),
        ...(options.random === undefined ? {} : { random: options.random }),
        ...(options.turns === undefined ? {} : { turns: options.turns }),
        ...(options.harnessDurations === true ? { since: h.clock.now } : {}),
        tls: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, sink: { write: (text: string) => { maskerLines.push(text); } },
    });
    closers.push(() => masker.close());
    // A masker releases nothing of an envelope issued before its start and the skew (services/masker/src/calls/release.ts): where it
    // releases, the world's requests come past them, as a masker in service takes them.
    if (options.release !== undefined) h.clock.advance(ENVELOPE_SKEW_SECONDS * 1000);
    // The wraps, minted by the masker and stored by the core, which opens neither.
    const root = masker.custody.mintWorkspaceRoot(PROJECT);
    await insertRootWrap(h.database.db, { projectId: PROJECT, generation: root.counter, keyId: root.kid, ciphertext: root.blob });
    let epochWrap = masker.custody.mintSpaceEpochKey(PROJECT, SPACE);
    const wrapKey = material.wrapKeys[0]!;
    // An epoch past a byte: the Space's key rotated by hand that many times in memory, the last one stored.
    for (let n = 0; n < (options.epochs ?? 0); n++) epochWrap = rotateEpochByHand(wrapKey, epochWrap).current;
    await insertEpochWrap(h.database.db, { projectId: PROJECT, clusterId: SPACE, epoch: epochWrap.counter, keyId: epochWrap.kid, ciphertext: epochWrap.blob });
    if (epochWrap.counter !== 0) await h.scratch.sql`UPDATE core.clusters SET current_epoch = ${epochWrap.counter} WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const toMasker = options.relays === true ? await tlsRelay(masker.port, {
        as: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, to: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca }, name: SERVICE_IDENTITY.masker,
    }) : null;
    if (toMasker !== null) closers.push(() => toMasker.close());
    const real = createMaskerChannel({ origin: toMasker?.origin ?? `https://127.0.0.1:${masker.port}`, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
    const hooks: MaskerHooks = {};
    const calls = { mask: 0, fingerprint: 0, reseal: 0, mint: 0, derived: 0, typed: 0, completion: 0, question: 0, turn: 0, turnFingerprint: 0, compute: 0, tool: 0, plan: 0, render: 0, admit: 0,
        release: 0 };
    const budgets: Array<number | undefined> = [];
    const fullBudgets: Array<number | undefined> = [];
    const channel: MaskerChannel = {
        async ingestMask(request, signal, traceId, budgetMs, fullMs) {
            calls.mask += 1;
            budgets.push(budgetMs);
            fullBudgets.push(fullMs);
            const sent = await real.ingestMask(hooks.beforeMask?.(request) ?? request, signal, traceId, budgetMs, fullMs);
            const answer = hooks.answered?.(sent) ?? sent;
            await hooks.onMasked?.(answer);
            await hooks.afterMask?.();
            return answer;
        },
        ingestFingerprint(request, signal, traceId, budgetMs) {
            calls.fingerprint += 1;
            budgets.push(budgetMs);
            return real.ingestFingerprint(hooks.beforeFingerprint?.(request) ?? request, signal, traceId, budgetMs);
        },
        async epochReseal(request, signal, traceId, budgetMs) {
            calls.reseal += 1;
            const answer = await real.epochReseal(request, signal, traceId, budgetMs);
            await hooks.afterReseal?.(request);
            return answer;
        },
        keyMint(request, signal, traceId, budgetMs) {
            calls.mint += 1;
            return real.keyMint(request, signal, traceId, budgetMs);
        },
        derivedMask(request, signal, traceId, budgetMs) {
            calls.derived += 1;
            budgets.push(budgetMs);
            return real.derivedMask(request, signal, traceId, budgetMs);
        },
        typeMask(request, signal, traceId, budgetMs) {
            calls.typed += 1;
            budgets.push(budgetMs);
            return real.typeMask(request, signal, traceId, budgetMs);
        },
        async completion(request, signal, traceId, budgetMs) {
            calls.completion += 1;
            budgets.push(budgetMs);
            const sent = hooks.beforeCompletion?.(request) ?? request;
            const answer = await real.completion(sent, hooks.completionSignal?.(signal) ?? signal, traceId, budgetMs);
            await hooks.onCompletion?.(sent, answer);
            return answer;
        },
        async questionMask(request, signal, traceId, budgetMs) {
            calls.question += 1;
            budgets.push(budgetMs);
            const sent = hooks.beforeQuestion?.(request) ?? request;
            const answer = await real.questionMask(sent, signal, traceId, budgetMs);
            await hooks.onQuestion?.(sent, answer);
            return answer;
        },
        async turnMask(request, signal, traceId, budgetMs) {
            calls.turn += 1;
            budgets.push(budgetMs);
            const sent = hooks.beforeTurn?.(request) ?? request;
            const answer = await real.turnMask(sent, signal, traceId, budgetMs);
            await hooks.onTurn?.(sent, answer);
            return answer;
        },
        async turnFingerprint(request, signal, traceId, budgetMs) {
            calls.turnFingerprint += 1;
            budgets.push(budgetMs);
            hooks.beforeTurnFingerprint?.();
            return real.turnFingerprint(request, signal, traceId, budgetMs);
        },
        async compute(request, signal, traceId, budgetMs) {
            calls.compute += 1;
            budgets.push(budgetMs);
            const answer = await real.compute(request, signal, traceId, budgetMs);
            hooks.onComputed?.(request, answer);
            return answer;
        },
        async toolMask(request, signal, traceId, budgetMs) {
            calls.tool += 1;
            budgets.push(budgetMs);
            const sent = await real.toolMask(request, signal, traceId, budgetMs);
            await hooks.onTool?.(request, sent);
            return hooks.toolAnswered?.(sent) ?? sent;
        },
        async planCompute(request, signal, traceId, budgetMs) {
            calls.plan += 1;
            budgets.push(budgetMs);
            const answer = await real.planCompute(hooks.beforePlan?.(request) ?? request, signal, traceId, budgetMs);
            hooks.onPlan?.(request, answer);
            return answer;
        },
        async releaseAdmit(request, signal, traceId, budgetMs) {
            calls.admit += 1;
            budgets.push(budgetMs);
            const answer = await real.releaseAdmit(request, signal, traceId, budgetMs);
            await hooks.onAdmitted?.(request, answer);
            return answer;
        },
        async release(request, signal, traceId, budgetMs) {
            calls.release += 1;
            budgets.push(budgetMs);
            const answer = await real.release(hooks.beforeRelease?.(request) ?? request, hooks.releaseSignal?.(signal) ?? signal, traceId, budgetMs);
            hooks.onReleased?.(request, answer);
            return hooks.releaseAnswered?.(answer) ?? answer;
        },
        async replyRender(request, signal, traceId, budgetMs) {
            calls.render += 1;
            budgets.push(budgetMs);
            if (request.operationId === HISTORY_RENDERED) {
                const page = hooks.beforeHistoryRender?.(request) ?? request;
                const rendered = await real.replyRender(page, signal, traceId, budgetMs);
                hooks.onHistoryRendered?.(page, rendered);
                return rendered;
            }
            if (request.operationId !== 'search' && request.operationId !== 'sendMessage') {
                const reply = hooks.beforeToolRender?.(request as ToolRenderRequest) ?? request as ToolRenderRequest;
                const rendered = await real.replyRender(reply, signal, traceId, budgetMs);
                hooks.onToolRendered?.(reply, rendered);
                return rendered;
            }
            const sent = hooks.beforeRender?.(request as ReplyRenderRequest) ?? request as ReplyRenderRequest;
            const answer = await real.replyRender(sent, signal, traceId, budgetMs);
            hooks.onRendered?.(sent, answer);
            return answer;
        },
        erasureKeepPart(request, signal, traceId, budgetMs) {
            return real.erasureKeepPart(request, signal, traceId, budgetMs);
        },
        erasureKeep(request, signal, traceId, budgetMs) {
            return real.erasureKeep(request, signal, traceId, budgetMs);
        },
        erasureHandles(request, signal, traceId, budgetMs) {
            return real.erasureHandles(request, signal, traceId, budgetMs);
        },
        erasureRewrite(request, signal, traceId, budgetMs) {
            return real.erasureRewrite(request, signal, traceId, budgetMs);
        },
        erasureOthers(request, signal, traceId, budgetMs) {
            return real.erasureOthers(request, signal, traceId, budgetMs);
        },
        async erasureReseal(request, signal, traceId, budgetMs) {
            return real.erasureReseal(request, signal, traceId, budgetMs);
        },
        async erasureForget(request, signal, traceId, budgetMs) {
            await hooks.beforeErasureForget?.(request);
            return real.erasureForget(request, signal, traceId, budgetMs);
        },
        async identityStep(request, signal, traceId, budgetMs) {
            const answer = await real.identityStep(request, signal, traceId, budgetMs);
            hooks.onSlice?.(request, answer);
            return answer;
        },
        async identityStage(request, signal, traceId, budgetMs) {
            await hooks.beforeStage?.(request);
            try {
                const answer = await real.identityStage(request, signal, traceId, budgetMs);
                hooks.onStaged?.(request, answer);
                return answer;
            } catch (error) {
                if (error instanceof MaskerRefused) hooks.onStaged?.(request, { refusal: error.refusal });
                throw error;
            }
        },
        identityClasses(request, signal, traceId, budgetMs) {
            return real.identityClasses(request, signal, traceId, budgetMs);
        },
        async identityArchives(request, signal, traceId, budgetMs) {
            await hooks.beforeArchives?.(request);
            return real.identityArchives(request, signal, traceId, budgetMs);
        },
        identityUnlinked(request, signal, traceId, budgetMs) {
            return real.identityUnlinked(request, signal, traceId, budgetMs);
        },
        identityRuntime(request, signal, traceId, budgetMs) {
            return real.identityRuntime(request, signal, traceId, budgetMs);
        },
        places: () => real.places(),
        identityList(request, signal, traceId, budgetMs) {
            return real.identityList(request, signal, traceId, budgetMs);
        },
    };
    const answers: Answered[] = [];
    const embedded: string[] = [];
    const embed: SearchRouteOptions['embed'] = (masked, project, signal, lines) => {
        embedded.push(masked);
        return options.embed === undefined ? Promise.resolve(vectorOf(masked, EMBEDDING_DIMENSIONS)) : options.embed(masked, project, signal, lines);
    };
    const sessions = createSessionReader({ store: new PostgresSessionStore(h.database.db), now: h.clock.now });
    const vocabulary = createViewVocabularyCache();
    const reader: typeof sessions = { ...sessions, prove: (...args) => { hooks.beforeFacts?.(); return sessions.prove(...args); } };
    // The ingress keys the masker's certificates certify, as the composition reads them: what an envelope's kid is held to.
    const served = servedIngressKids({ certificates: material.document.certificates });
    const identities = createIdentityRoutes({ database: h.database, masker: channel, now: h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }) });
    // One limiter for every route, as the composition holds one (application.ts): a key's app's bucket is one across its routes.
    const limiter = options.limits === undefined ? undefined : createCredentialLimiter({ now: h.clock.now, startedAt: HARNESS_PROCESS_STARTED_MS, limits: options.limits });
    const server = await startHttpServer(createRequestListener({
        plane: 'core', surface: SURFACE_OF_THE_SUITE, timer: h.timer, clock: h.clock.now,
        handlers: {
            ingestMemory: createSealedIngestRoute({
                database: h.database, reader, masker: channel, origins: CONFIGURED_ORIGINS, ingress: served, now: h.clock.now,
                ...(limiter === undefined ? {} : { limiter }),
            }),
            // The question's vector as the worker's double gives a passage's (embedding/testing/transport.ts): the same text, the same vector.
            search: createSearchRoute({
                database: h.database, reader, masker: channel, origins: CONFIGURED_ORIGINS, ingress: served, now: h.clock.now,
                embed, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary,
                ...(options.computation === undefined ? {} : { answers: { computation: options.computation } }),
                ...(limiter === undefined ? {} : { limiter }),
            }),
            createConversation: createConversationRoute({
                database: h.database, reader, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }), now: h.clock.now,
            }),
            // A history in clear, the sealed read's entry and the masker's rendering.
            readHistory: createHistoryRoute({
                database: h.database, reader, masker: channel, origins: CONFIGURED_ORIGINS, ingress: served, now: h.clock.now, vocabulary,
                ...(limiter === undefined ? {} : { limiter }),
            }),
            readMaskedHistory: createMaskedHistoryRoute({
                database: h.database, reader, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }), now: h.clock.now,
                ...(limiter === undefined ? {} : { limiter }),
            }),
            // The chat's deletions, the masker told once each committed.
            ...createChatDeletionRoutes({
                database: h.database, reader, masker: channel, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }), now: h.clock.now,
            }),
            // A turn, on the search's vectors and the same cache of the readers' views.
            sendMessage: createTurnRoute({
                database: h.database, reader, masker: channel, origins: CONFIGURED_ORIGINS, ingress: served, now: h.clock.now,
                embed, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary,
                ...(options.computation === undefined ? {} : { answers: { computation: options.computation } }),
                ...(limiter === undefined ? {} : { limiter }),
            }),
            // An administrator's list of the identities and the link and veto it is acted on by, the core's own routes on its proof.
            ...createIdentityListRoute({ database: h.database, masker: channel, now: h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }) }),
            linkIdentities: identities.linkIdentities,
            vetoIdentities: identities.vetoIdentities,
            // A type an administrator declares, its texts masked by the world's masker, and a version's state.
            ...createTypeRoutes({ database: h.database, masker: channel, reader, now: h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }) }),
            // The opened tools' routes, on the search's vectors and the same cache of the readers' views.
            ...createToolRoutes({
                database: h.database, reader, masker: channel, origins: CONFIGURED_ORIGINS, ingress: served, now: h.clock.now, embed, embeddingModel: EMBEDDING_SPACE_STAMP, vocabulary,
                ...(limiter === undefined ? {} : { limiter }),
            }),
        },
        onAnswered: (answer) => answers.push(answer),
        log: { logger: h.logger, pool: () => h.database.connections(), clock: h.clock.now },
    }), { port: 0 });
    closers.push(() => server.close());
    const door = toMasker === null ? null : await httpRelay(server.url);
    if (door !== null) closers.push(() => door.close());
    const listener = door?.origin ?? server.url;
    const ingress = certifiedKey(anchor, material.document.certificates, 'ingress-p256', startedAt);
    const signing = certifiedKey(anchor, material.document.certificates, 'reply-sign-p256', startedAt);
    const signingKey: SealedWorld['signingKey'] = (kid) => Promise.resolve(kid === signing.kid ? signing.jwk : null);

    const seal: SealedWorld['seal'] = (bearer, payload, over = {}) => sealEnvelope({
        ingressKey: ingress, workspace: PROJECT, spaces: [SPACE], bearer, operation: 'ingest', consent: { mode: 'masked' }, iat: nowS(),
        payload: typeof payload === 'string' ? payload : JSON.stringify(payload), ...over,
    });
    const post: SealedWorld['post'] = async ({ bearer, envelope, proof, idempotencyKey, headers, target, key, endUser }) => {
        const signed = proof !== undefined ? proof : key === undefined ? null : await envelopeProof(key, envelope, { origin: ORIGIN, target: target ?? TARGET, ...(endUser === undefined ? {} : { endUser }) });
        const before = answers.length;
        const refusedBefore = h.logger.refusals().total;
        const response = await fetch(`${listener}${target ?? TARGET}`, {
            method: 'POST',
            headers: {
                'content-type': 'application/jose',
                ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }),
                ...(idempotencyKey === null ? {} : { 'idempotency-key': idempotencyKey ?? randomUUID() }),
                ...(signed === null ? {} : { 'gb-envelope-proof': signed }),
                ...(endUser === undefined ? {} : { 'gb-end-user': endUser }),
                ...headers,
            },
            body: envelope,
        });
        const text = await response.text();
        const body = text === '' ? {} : JSON.parse(text) as SealedAnswer['body'];
        if (response.status >= 400) {
            assert.equal(response.headers.get('content-type'), 'application/problem+json', text);
            const [operation, declared] = declaredAt(target ?? TARGET);
            assert.ok(declared.includes(body.code as string) || (BOUNDARY_CODES as readonly string[]).includes(body.code as string), `a code ${operation} does not declare: ${body.code}`);
        }
        const { total, byPath } = h.logger.refusals();
        assert.equal(total, refusedBefore, `the central logger refused a field of the sealed route's line: ${[...byPath.keys()].join(', ')}`);
        return { status: response.status, headers: response.headers, body, outcome: answers[before]?.outcome };
    };
    const searched: SealedWorld['searched'] = async (asker, payload, consent = 'clear') => {
        const replyKey = await generateReplyKey();
        const envelope = await seal(asker.bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: consent } });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
        const answer = await post({ bearer: asker.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        const body = JSON.stringify(answer.body);
        const opened = await openReply(body, { replyKey, operationId: 'search', proof, rendering: { signingKey } });
        assert.ok(opened.ok, JSON.stringify(opened));
        const plaintext = new TextDecoder().decode(opened.plaintext);
        const beside = rendered('search', JSON.parse(plaintext), opened.frame);
        assert.ok(beside.ok, JSON.stringify(beside));
        return { body, plaintext, result: beside.result, outcome: answer.outcome as Record<string, unknown> };
    };
    const conversation: SealedWorld['conversation'] = async (asker, choices = {}, endUser) => {
        const body = JSON.stringify(choices);
        const headers: Record<string, string> = { 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...(endUser === undefined ? {} : { 'gb-end-user': endUser }) };
        const proof = await requestProof(asker.key, { method: 'POST', origin: ORIGIN, target: CONVERSATIONS_TARGET, iat: nowS(), bearer: asker.bearer, body, headers });
        const response = await fetch(`${listener}${CONVERSATIONS_TARGET}`, { method: 'POST', headers: { ...headers, authorization: `Bearer ${asker.bearer}`, 'gb-request-proof': proof }, body });
        const text = await response.text();
        assert.equal(response.status, 201, text);
        return (JSON.parse(text) as { readonly conversationId: string }).conversationId;
    };
    const deleted: SealedWorld['deleted'] = async (asker, conversationId, over = {}) => {
        const target = `${CONVERSATIONS_TARGET}/${conversationId}${over.message === undefined ? '' : `/messages/${over.message}`}`;
        const headers: Record<string, string> = over.endUser === undefined ? {} : { 'gb-end-user': over.endUser };
        const proof = await requestProof(asker.key, { method: 'DELETE', origin: ORIGIN, target, iat: nowS(), bearer: asker.bearer, headers });
        const before = answers.length;
        const response = await fetch(`${listener}${target}`, { method: 'DELETE', headers: { ...headers, authorization: `Bearer ${asker.bearer}`, 'gb-request-proof': proof } });
        const text = await response.text();
        const body = text === '' ? {} : JSON.parse(text) as Record<string, unknown>;
        if (response.status >= 400) {
            const [operation, declared] = declaredAt(target, 'DELETE');
            assert.ok(declared.includes(body.code as string) || (BOUNDARY_CODES as readonly string[]).includes(body.code as string), `a code ${operation} does not declare: ${String(body.code)}`);
        }
        return { status: response.status, body, outcome: answers[before]?.outcome };
    };
    const forgot: SealedWorld['forgot'] = async (asker, conversationId, message, ids, over = {}) => {
        const target = `${CONVERSATIONS_TARGET}/${conversationId}/messages/${message}/forget`;
        const body = JSON.stringify({ ids });
        const headers: Record<string, string> = { 'content-type': 'application/json', ...(over.endUser === undefined ? {} : { 'gb-end-user': over.endUser }) };
        const proof = await requestProof(asker.key, { method: 'POST', origin: ORIGIN, target, iat: nowS(), bearer: asker.bearer, body, headers });
        const before = answers.length;
        const response = await fetch(`${listener}${target}`, { method: 'POST', headers: { ...headers, authorization: `Bearer ${asker.bearer}`, 'gb-request-proof': proof }, body });
        const text = await response.text();
        const read = text === '' ? {} : JSON.parse(text) as Record<string, unknown>;
        if (response.status >= 400) {
            const [operation, declared] = declaredAt(target, 'POST');
            assert.ok(declared.includes(read.code as string) || (BOUNDARY_CODES as readonly string[]).includes(read.code as string), `a code ${operation} does not declare: ${String(read.code)}`);
        }
        return { status: response.status, body: read, outcome: answers[before]?.outcome };
    };
    const chatted: SealedWorld['chatted'] = async (asker, conversationId, payload, over = {}) => {
        const replyKey = await generateReplyKey();
        const message = over.message ?? newMemoryId();
        const idempotencyKey = over.idempotencyKey ?? randomUUID();
        const target = turnTarget(conversationId);
        const envelope = await seal(asker.bearer, payload, {
            operation: 'chat', idempotencyKey, replyKey: replyKey.publicJwk, consent: { mode: over.consent ?? 'masked' },
            conversation: {
                conv: conversationId, csp: SPACE, msg: message, want: over.want ?? 'answer', ...(over.publish === undefined ? {} : { pub: over.publish }),
                ...(over.zone === undefined ? {} : { zone: over.zone }),
            }, ...over.envelope,
        });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target, ...(over.endUser === undefined ? {} : { endUser: over.endUser }) });
        const answer = await post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey, ...(over.endUser === undefined ? {} : { endUser: over.endUser }) });
        if (answer.status !== 200) return { answer, message, idempotencyKey, result: null, rendered: null };
        const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'sendMessage', proof, rendering: { signingKey } });
        assert.ok(opened.ok, JSON.stringify(opened));
        const result = JSON.parse(new TextDecoder().decode(opened.plaintext)) as Record<string, unknown>;
        const beside = rendered('sendMessage', result, opened.frame);
        return { answer, message, idempotencyKey, result, rendered: beside.ok ? beside.result : null };
    };
    const maskedHistory: SealedWorld['maskedHistory'] = async (asker, conversationId, over = {}) => {
        const replyKey = await generateReplyKey();
        const query = [...(over.limit === undefined ? [] : [`limit=${over.limit}`]), ...(over.cursor === undefined ? [] : [`cursor=${encodeURIComponent(over.cursor)}`])].join('&');
        const target = `${CONVERSATIONS_TARGET}/${conversationId}/history/masked${query === '' ? '' : `?${query}`}`;
        const body = JSON.stringify({ replyKey: replyKey.publicJwk });
        const headers: Record<string, string> = { 'content-type': 'application/json', ...(over.endUser === undefined ? {} : { 'gb-end-user': over.endUser }) };
        const proof = await requestProof(asker.key, { method: 'POST', origin: ORIGIN, target, iat: nowS(), bearer: asker.bearer, body, headers });
        const before = answers.length;
        const response = await fetch(`${listener}${target}`, { method: 'POST', headers: { ...headers, authorization: `Bearer ${asker.bearer}`, 'gb-request-proof': proof }, body });
        const text = await response.text();
        const answered = text === '' ? {} : JSON.parse(text) as Record<string, unknown>;
        if (response.status >= 400) {
            const [operation, declared] = declaredAt(target);
            assert.ok(declared.includes(answered.code as string) || (BOUNDARY_CODES as readonly string[]).includes(answered.code as string), `a code ${operation} does not declare: ${String(answered.code)}`);
            return { status: response.status, body: answered, outcome: answers[before]?.outcome, page: null };
        }
        const opened = await openReply(text, { replyKey, operationId: 'readMaskedHistory', proof });
        assert.ok(opened.ok, JSON.stringify(opened));
        return { status: response.status, body: answered, outcome: answers[before]?.outcome, page: JSON.parse(new TextDecoder().decode(opened.plaintext)) as HistoryPage };
    };
    const history: SealedWorld['history'] = async (asker, conversationId, over = {}) => {
        const replyKey = await generateReplyKey();
        const target = `${CONVERSATIONS_TARGET}/${conversationId}/history`;
        const envelope = await seal(asker.bearer, {}, {
            operation: 'history', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: over.consent ?? 'clear' },
            conversation: { conv: conversationId, csp: SPACE, ...(over.limit === undefined ? {} : { lim: over.limit }), ...(over.cursor === undefined ? {} : { cur: over.cursor }) }, ...over.envelope,
        });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target, ...(over.endUser === undefined ? {} : { endUser: over.endUser }) });
        const answer = await post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null, ...(over.endUser === undefined ? {} : { endUser: over.endUser }) });
        if (answer.status !== 200) return { answer, page: null, rendered: null };
        const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'readHistory', proof, rendering: { signingKey } });
        assert.ok(opened.ok, JSON.stringify(opened));
        const page = JSON.parse(new TextDecoder().decode(opened.plaintext)) as HistoryPage;
        const beside = rendered('readHistory', page, opened.frame);
        return { answer, page, rendered: beside.ok ? beside.result as HistoryPage : null, ...(beside.ok ? {} : { refused: beside.code }) };
    };
    const ingest: SealedWorld['ingest'] = async (session, content, over = {}) => {
        const memoryId = over.memoryId ?? newMemoryId();
        const idempotencyKey = over.idempotencyKey ?? randomUUID();
        const { typed } = over;
        const payload = {
            memoryId, ...(typed === undefined ? { content } : { type: typed.type, records: typed.records }), ...(over.provenance === undefined ? {} : { provenance: over.provenance }),
            ...(over.publishToSpace === undefined ? {} : { publishToSpace: over.publishToSpace }),
            ...(over.speaker === undefined ? {} : { speaker: over.speaker }), ...(over.source === undefined ? {} : { source: over.source }),
            ...(over.zone === undefined ? {} : { zone: over.zone }), ...(over.replaces === undefined ? {} : { replaces: over.replaces }),
        };
        const selector = typed === undefined ? null : typed.selector === undefined ? `${typed.type.id}@${typed.type.version}` : typed.selector;
        const copies = over.copies !== undefined ? over.copies : copiedTags(payloadTexts(typed === undefined ? { content } : { records: typed.records }));
        const envelope = await seal(session.bearer, payload, {
            idempotencyKey, ...(over.iat === undefined ? {} : { iat: over.iat }), ...(over.space === undefined ? {} : { spaces: [over.space] }),
            ...(selector === null ? {} : { selector }), ...(copies === null || copies.length === 0 ? {} : { copies }),
        });
        const replaced = over.replacesHeader !== undefined ? over.replacesHeader : (over.replaces as { readonly document?: unknown } | undefined)?.document;
        const named = { ...(over.documentPage === undefined ? {} : { 'gb-document-page': over.documentPage }), ...(typeof replaced === 'string' ? { 'gb-replaces': replaced } : {}) };
        const headers = Object.keys(named).length === 0 ? {} : { headers: named };
        const target = over.space === undefined ? {} : { target: `/v1/projects/${PROJECT}/spaces/${over.space}/memories` };
        return { ...await post({ bearer: session.bearer, envelope, idempotencyKey, key: session.key, ...(over.endUser === undefined ? {} : { endUser: over.endUser }), ...headers, ...target }),
            memoryId, idempotencyKey };
    };
    const keys = apiKeyWorld(h.scratch);
    let appId: string | null = null;
    const issueKey: SealedWorld['issueKey'] = async (over = {}) => {
        appId ??= await keys.app(PROJECT);
        const written = await keys.key({ projectId: PROJECT, appId, heldBy: 'owner', spaceIds: [SPACE], createdAt: new Date(h.clock.now()), ...over });
        return { bearer: written.bearer, key: await importClientKey(written.client.privateJwk), written };
    };
    const endUser: SealedWorld['endUser'] = async (named) => {
        appId ??= await keys.app(PROJECT);
        return keys.endUser(PROJECT, named ?? appId);
    };
    const rotate: SealedWorld['rotate'] = async () => {
        const { current, retired } = rotateEpochByHand(wrapKey, epochWrap);
        await h.scratch.sql.begin(async (q) => {
            await q`UPDATE core.enclave_wraps SET purpose = ${retired.purpose}, ciphertext = ${Buffer.from(retired.blob)} WHERE project_id = ${PROJECT} AND scope = ${SPACE} AND counter = ${retired.counter} AND key_id = ${retired.kid}`;
            await q`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext) VALUES (${PROJECT}, ${current.purpose}, ${SPACE}, ${SPACE}, ${current.counter}, ${current.kid}, ${Buffer.from(current.blob)})`;
            await q`UPDATE core.clusters SET current_epoch = ${current.counter} WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
        });
        epochWrap = current;
        return current.counter;
    };
    const worker: SealedWorld['worker'] = (test, overrides = {}) => startWorldWorker(test, { h, channel, closers }, overrides);
    const everything: SealedWorld['everything'] = async () => {
        const read = new Map<string, string>();
        const tables = await h.scratch.sql<Array<{ tablename: string }>>`SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'core' ORDER BY tablename`;
        // A vector's floats are the embedding double's draws from the masked text, never a writing: five given digits turn up among a
        // vector's 1,536 floats in about one vector in 25, so its columns are left out, and every other column is read.
        const vectors = await h.scratch.sql<Array<{ tablename: string; attname: string }>>`
            SELECT c.relname AS tablename, a.attname::text AS attname FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace JOIN pg_catalog.pg_type y ON y.oid = a.atttypid
            WHERE n.nspname = 'core' AND a.attnum > 0 AND NOT a.attisdropped AND y.typname IN ('vector', 'halfvec', 'sparsevec')`;
        for (const { tablename } of tables) {
            const left = vectors.filter((vector) => vector.tablename === tablename).map((vector) => `'${vector.attname.replaceAll('\'', '\'\'')}'`);
            const selected = left.length === 0 ? 'pg_catalog.to_jsonb(t)' : `pg_catalog.to_jsonb(t) OPERATOR(pg_catalog.-) ARRAY[${left.join(', ')}]::text[]`;
            const rowsOf = await h.scratch.sql.unsafe(`SELECT (${selected})::text AS row FROM core.${tablename} t`);
            read.set(`core.${tablename}`, rowsOf.map((row) => String(row.row)).join('\n'));
        }
        return { tables: read, coreLines: JSON.stringify(h.lines), maskerLines: maskerLines.join(''), answers: JSON.stringify(answers) };
    };
    const holding: SealedWorld['holding'] = async (needle) => {
        const found: string[] = [];
        const holds = (text: string) => holdsNeedle(text, needle);
        const read = await everything();
        for (const [table, rows] of read.tables) for (const row of rows.split('\n')) if (holds(row.toLowerCase()) || holds(row)) found.push(table);
        if (holds(read.coreLines)) found.push('the core\'s lines');
        if (holds(read.maskerLines)) found.push('the masker\'s lines');
        if (holds(read.answers)) found.push('the answers');
        return [...new Set(found)];
    };
    const identityOfName: SealedWorld['identityOfName'] = (type, surface) => {
        const { keys } = openRootHeld(masker.custody, PROJECT, [root]);
        try {
            return identify(keys, type, canonicalName(surface, type)).id;
        } finally {
            forgetTagKeys(keys);
        }
    };
    const rootKeys: SealedWorld['rootKeys'] = () => openRootHeld(masker.custody, PROJECT, [root]).keys;
    const proven: SealedWorld['proven'] = async (bearer, target, body, idempotencyKey) => {
        const text = JSON.stringify(body);
        const headers = { 'content-type': 'application/json', ...(idempotencyKey === undefined ? {} : { 'idempotency-key': idempotencyKey }) };
        const proof = await h.proofFor(bearer, 'POST', target, { body: text, headers });
        const response = await fetch(`${listener}${target}`, { method: 'POST', headers: { ...headers, authorization: `Bearer ${bearer}`, [REQUEST_PROOF_HEADER]: proof }, body: text });
        return { status: response.status, text: await response.text(), proof };
    };
    return {
        identityOfName, rootKeys,
        h, masker, material, anchor, ner, server, channel, hooks, maskerTimer: masked, calls, model, embedded, budgets, fullBudgets, maskerLines, relays: toMasker === null ? null : { masker: toMasker, door, core: null }, answers, ingress, epochWrap: () => epochWrap, signingKey,
        signIn: (subject = SUBJECT) => h.signIn(subject), issueKey, newApp: () => keys.app(PROJECT), endUser, seal, post, searched, proven, conversation, deleted, forgot, chatted, maskedHistory, history, ingest, rotate,
        worker, holding, everything,
    };
}
