// The internal channel core -> masker: the calls of packages/masker-wire on mTLS, one request each, ended with the request's signal.
// The core holds nothing to open what it carries: an envelope, wraps and ciphertexts, in base64url. What a call may come to is a value
// of the wire's or one of two errors, MaskerRefused with its closed code, and MaskerUnavailable for whatever else -- no answer, a
// certificate that does not verify, an answer of another shape, a deadline --: no fallback, the route answers masker_unavailable, and
// no body of the masker's is read further.
//
// Its client certificate is what the masker's listener identifies the core by; the masker's own is checked here, its common name
// the masker's service identity (packages/masker-wire, SERVICE_IDENTITY). The request's trace id travels in its header, so that the
// masker's lines of a request carry it, never its bearer nor its body; and the call's budget in its own, the time the caller gives the
// masker, which never works on the call past it (BUDGET_HEADER). Nothing here logs: a route's answer has the outcome.

import https from 'node:https';
import type { TLSSocket } from 'node:tls';
import {
    BUDGET_HEADER, FULL_BUDGET_HEADER, MASKER_CALL_MAX_BYTES, MASKER_PATHS, MASKER_REFUSAL_STATUS, PLACES, PLACES_HEADER, SERVICE_IDENTITY, TRACE_HEADER, isCompletionAnswer, isComputeAnswer, isDerivedMaskAnswer, isTypeMaskAnswer, isEpochResealAnswer,
    isErasureForgetAnswer, isErasureHandlesAnswer, isErasureKeepAnswer, isErasurePartAnswer, isErasureResealAnswer, isErasureRewriteAnswer, isIngestFingerprintAnswer,
    isIngestMaskAnswer, isKeyMintAnswer,
    isPlanComputeAnswer, isQuestionMaskAnswer, isReleaseAdmitAnswer, isReleaseAnswer, isReplyRenderAnswer, isToolMaskAnswer, isTurnFingerprintAnswer, isTurnMaskAnswer, readRefusal, refusalAsks, refusalIssues,
    type ReleaseAdmitAnswer, type TurnFingerprintAnswer, type TurnFingerprintRequest, type TurnMaskAnswer, type TurnMaskRequest,
    type ReleaseAdmitRequest, type ReleaseAnswer, type ReleaseRequest, type CompletionAnswer, type CompletionRequest, type ComputeAnswer, type ComputeRequest, type DerivedMaskAnswer, type DerivedMaskRequest, type TypeMaskAnswer, type TypeMaskRequest, type EpochResealAnswer,
    type EpochResealRequest, type ErasureForgetAnswer, type ErasureForgetRequest, type ErasureHandlesAnswer, type ErasureHandlesRequest, type ErasureKeepAnswer, type ErasureKeepRequest,
    type ErasureKeepPartRequest, type ErasureOthersRequest, type PayloadRefusal, type RecordRefusal, type ErasurePartAnswer, type ErasureResealAnswer, type ErasureResealRequest, type ErasureRewriteAnswer, type ErasureRewriteRequest,
    type IngestFingerprintAnswer, type IngestFingerprintRequest, type IngestMaskAnswer, type IngestMaskRequest, type KeyMintAnswer,
    type KeyMintRequest, type MaskerRefusal, type PlanComputeAnswer, type PlanComputeRequest, type QuestionMaskAnswer, type QuestionMaskRequest, type ReplyRenderAnswer,
    type HistoryRenderRequest, type ReplyRenderRequest, type ToolMaskAnswer, type ToolMaskRequest, isIdentityArchivesAnswer, isIdentityClassesAnswer, isIdentityRuntimeAnswer, isIdentityStepAnswer,
    type IdentityArchivesAnswer, type IdentityArchivesRequest, type IdentityClassesAnswer, type IdentityClassesRequest, type IdentityRuntimeAnswer,
    type IdentityRuntimeRequest, type IdentityStageAnswer, type IdentityStageRequest, isIdentityStageAnswer, type IdentityStepAnswer, type IdentityStepRequest, isIdentityUnlinkedAnswer, type IdentityUnlinkedAnswer, type IdentityUnlinkedRequest,
    type IdentityListAnswer, type IdentityListRequest,
} from '../../../../packages/masker-wire/src/index.ts';

/** The masker answered with a refusal of its closed set; a completion's by its model's outcome, with the requests the model was sent. */
export class MaskerRefused extends Error {
    readonly refusal: MaskerRefusal;
    readonly asks: number | null;
    /**
     * What it is about, where the masker says: of a typed write's records, the paths of the values its contract refuses, each with why
     * (RecordRefusal); of a payload off its form, the place of it (PayloadRefusal), all that the core learns of one. None of any other refusal.
     */
    readonly issues: ReadonlyArray<RecordRefusal> | ReadonlyArray<PayloadRefusal> | null;
    constructor(refusal: MaskerRefusal, asks: number | null = null, issues: ReadonlyArray<RecordRefusal> | ReadonlyArray<PayloadRefusal> | null = null) {
        super(`the masker refused: ${refusal}`);
        this.name = 'MaskerRefused';
        this.refusal = refusal;
        this.asks = asks;
        this.issues = issues;
    }
}

/** The masker could not be asked, or its answer is none of the channel's. */
export class MaskerUnavailable extends Error {
    constructor() {
        super('the masker is unavailable');
        this.name = 'MaskerUnavailable';
    }
}

/** A call's budget, in whole milliseconds from 1: the masker's deadline for it, when its caller has one shorter than the masker's own. */
export type CallBudget = number;

export type MaskerChannel = {
    ingestMask(request: IngestMaskRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget, fullMs?: CallBudget): Promise<IngestMaskAnswer>;
    ingestFingerprint(request: IngestFingerprintRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IngestFingerprintAnswer>;
    epochReseal(request: EpochResealRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<EpochResealAnswer>;
    /** A new workspace's root, or a new Space's first epoch key, as its wrap: what a creation stores beside the row it writes. */
    keyMint(request: KeyMintRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<KeyMintAnswer>;
    /** Texts a model generated from masked text, masked as their source was, before they are stored or sent to another model: a derived write. */
    derivedMask(request: DerivedMaskRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<DerivedMaskAnswer>;
    typeMask(request: TypeMaskRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<TypeMaskAnswer>;
    /**
     * A search's answer's masked prompt, sent to the chat model by the masker, and what the model wrote masked as the request's source was:
     * the direct answer, or a step of its agent's. Its budget is the step's, AGENT_STEP_MS at the most (packages/masker-wire, completion.ts).
     */
    completion(request: CompletionRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<CompletionAnswer>;
    /**
     * A question, sealed by its client, masked as its project's documents were and reconciled with the project's clear vocabulary, read-only:
     * what the search reads before any statement. The masker down or past the budget, the route answers its 503 and searches nothing: no
     * fallback, neither on the clear the core never opens nor on a question unmasked.
     */
    questionMask(request: QuestionMaskRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<QuestionMaskAnswer>;
    /** A chat's turn, sealed by its client, masked in one detection for the write its thread keeps and the question its search reads. */
    turnMask(request: TurnMaskRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<TurnMaskAnswer>;
    /** A turn asked again under its operation's key: F of what it asks, which its row keeps, and its consent's exits; no NER, no model. */
    turnFingerprint(request: TurnFingerprintRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<TurnFingerprintAnswer>;
    /** An operation on Tier 3 values, by its form, under a request's continuation: its handle, kind and public size, and its result sealed. */
    compute(request: ComputeRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ComputeAnswer>;
    /** An opened tool's call, sealed by its client: opened and handed back with its clear texts masked, a filter's as its rows write it and any other as a question's, which the tool then reads. */
    toolMask(request: ToolMaskRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ToolMaskAnswer>;
    /** An opened `private` call's steps that depend on a value, in one call under its continuation: each step's handle, kind and public size. */
    planCompute(request: PlanComputeRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<PlanComputeAnswer>;
    /**
     * A reply asked in clear on the sealed path, or a history's page, rendered by the masker and sealed for its reader's reply key (gbreply/1):
     * what the core relays and cannot open.
     */
    replyRender(request: ReplyRenderRequest | HistoryRenderRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ReplyRenderAnswer>;
    /** The tags a search's marked names tie to in its last step's prompt, its one release held where any does: no model is called. */
    releaseAdmit(request: ReleaseAdmitRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ReleaseAdmitAnswer>;
    /** The release: the prompt shown to the destination once and what came of it sealed for the reader, one length, which the core relays unread. */
    release(request: ReleaseRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ReleaseAnswer>;
    /** A part of a keeping's operation, its names at 0 and some of the project's texts and keys past it, read into the masker's book of it: how many parts it holds. */
    erasureKeepPart(request: ErasureKeepPartRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasurePartAnswer>;
    /** The canonicals of names whose last value a Space's purge is about to delete, its operation's parts held, confirmed and sealed past the Space, in order, once. */
    erasureKeep(request: ErasureKeepRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasureKeepAnswer>;
    /** Her identities confirmed from the registry's sealed canonicals, in order, each a name's erasure key and its words' keys: what finds her names in clear. */
    erasureHandles(request: ErasureHandlesRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasureHandlesAnswer>;
    /**
     * Texts of rows that hold a name of hers in clear, or a reading's, each name written [REDACTED] and nothing else changed, with the keys of the pieces of
     * the words left in clear: the masker's side of the erasure's rewrite (services/core/src/repositories/storeErasure.ts, ClearFormsRewrite).
     */
    erasureRewrite(request: ErasureRewriteRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasureRewriteAnswer>;
    /** A part of a reading of the project's names beside texts its rewrite reads, its texts at 0 and some of the names' keys past it: how many parts the masker holds. */
    erasureOthers(request: ErasureOthersRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasurePartAnswer>;
    /** One write's dictionary sealed again under the Space's current epoch without her forms, her pairs and her values: the whole new dictionary. */
    erasureReseal(request: ErasureResealRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasureResealAnswer>;
    /** The masker's sessions of a workspace ended, their caches with them, at a person's erasure and once a deletion committed: how many. */
    erasureForget(request: ErasureForgetRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<ErasureForgetAnswer>;
    /** A slice of a project's identity step: the rows it adds to the archives and, once nothing is left to judge, the generation to publish. */
    identityStep(request: IdentityStepRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityStepAnswer>;
    /** A part of a slice's inputs, held by the masker until the slice's call takes it: how many of the slice's parts it holds. */
    identityStage(request: IdentityStageRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityStageAnswer>;
    /** An administrator's operation on the classes, or an erasure's, computed with the last step's scores: what it writes and publishes. */
    identityClasses(request: IdentityClassesRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityClassesAnswer>;
    /** The rows of the step's archives that hold what an erasure takes, by key. */
    identityArchives(request: IdentityArchivesRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityArchivesAnswer>;
    /** The identities the step read beside a person's class and did not link, for her erasure's proposal and its confirmation. */
    identityUnlinked(request: IdentityUnlinkedRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityUnlinkedAnswer>;
    /** The judge's runtime the masker reads, by its fingerprint: a body of no member. */
    identityRuntime(request: IdentityRuntimeRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityRuntimeAnswer>;
    /** A page of an administrator's list of identities asked in clear, its forms rendered and sealed for the reply key its body names (gbreply/1). */
    identityList(request: IdentityListRequest, signal: AbortSignal, traceId?: string, budgetMs?: CallBudget): Promise<IdentityListAnswer>;
    /** The places the masker's last answer declared (masker-wire, PLACES_HEADER): what a caller holds its calls of the ingest's class at once to; none before one. */
    places(): number | null;
};

export type MaskerChannelOptions = {
    /** Its origin on the internal network: `https://host:port`, TLS and its peer's identity checked. */
    readonly origin: string;
    readonly tls: { readonly key: string | Buffer; readonly cert: string | Buffer; readonly ca: string | Buffer };
};

/** The channel over mTLS, one connection a call's: a pool's reuse is the deploy's measure to make. */
export function createMaskerChannel(options: MaskerChannelOptions): MaskerChannel {
    const { hostname, port } = new URL(options.origin);
    let declared: number | null = null;
    const call = <T>(path: string, body: unknown, shaped: (answer: unknown) => answer is T, signal: AbortSignal, traceId: string | undefined, budgetMs: CallBudget | undefined,
        fullMs?: CallBudget): Promise<T> => new Promise<T>((resolve, reject) => {
        if ([budgetMs, fullMs].some((ms) => ms !== undefined && (!Number.isSafeInteger(ms) || ms < 1))) throw new RangeError('a call\'s budget is a whole number of milliseconds, at least one');
        const payload = Buffer.from(JSON.stringify(body), 'utf8');
        const unavailable = () => reject(new MaskerUnavailable());
        const request = https.request({
            hostname, port: Number(port), path, method: 'POST', agent: false, signal, key: options.tls.key, cert: options.tls.cert, ca: options.tls.ca,
            rejectUnauthorized: true, minVersion: 'TLSv1.3', servername: SERVICE_IDENTITY.masker,
            checkServerIdentity: (_host, certificate) => (certificate.subject?.CN === SERVICE_IDENTITY.masker ? undefined : new Error('another service')),
            headers: {
                'content-type': 'application/json', 'content-length': payload.length,
                ...(traceId === undefined ? {} : { [TRACE_HEADER]: traceId }), ...(budgetMs === undefined ? {} : { [BUDGET_HEADER]: String(budgetMs) }),
                ...(fullMs === undefined ? {} : { [FULL_BUDGET_HEADER]: String(fullMs) }),
            },
        }, (response) => {
            const chunks: Buffer[] = [];
            let size = 0;
            const peer = (response.socket as TLSSocket).getPeerCertificate?.().subject?.CN;
            const places = response.headers[PLACES_HEADER];
            if (peer === SERVICE_IDENTITY.masker && typeof places === 'string' && PLACES.test(places)) declared = Number(places);
            response.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MASKER_CALL_MAX_BYTES) {
                    request.destroy();
                    unavailable();
                    return;
                }
                chunks.push(chunk);
            });
            response.on('error', unavailable);
            response.on('end', () => {
                let parsed: unknown;
                try {
                    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                } catch {
                    unavailable();
                    return;
                }
                if (peer !== SERVICE_IDENTITY.masker) return unavailable();
                if (response.statusCode === 200) return shaped(parsed) ? resolve(parsed) : unavailable();
                const refusal = response.statusCode === MASKER_REFUSAL_STATUS ? readRefusal(parsed) : null;
                return refusal === null ? unavailable() : reject(new MaskerRefused(refusal, refusalAsks(parsed), refusalIssues(parsed)));
            });
        });
        request.on('error', unavailable);
        request.end(payload);
    });
    return Object.freeze({
        ingestMask: (request, signal, traceId, budgetMs, fullMs) => call(MASKER_PATHS.ingestMask, request, isIngestMaskAnswer, signal, traceId, budgetMs, fullMs),
        ingestFingerprint: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.ingestFingerprint, request, isIngestFingerprintAnswer, signal, traceId, budgetMs),
        epochReseal: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.epochReseal, request, isEpochResealAnswer, signal, traceId, budgetMs),
        keyMint: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.keyMint, request, isKeyMintAnswer, signal, traceId, budgetMs),
        derivedMask: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.derivedMask, request, isDerivedMaskAnswer, signal, traceId, budgetMs),
        typeMask: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.typeMask, request, isTypeMaskAnswer, signal, traceId, budgetMs),
        completion: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.completion, request, isCompletionAnswer, signal, traceId, budgetMs),
        questionMask: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.questionMask, request, isQuestionMaskAnswer, signal, traceId, budgetMs),
        turnMask: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.turnMask, request, isTurnMaskAnswer, signal, traceId, budgetMs),
        turnFingerprint: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.turnFingerprint, request, isTurnFingerprintAnswer, signal, traceId, budgetMs),
        compute: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.compute, request, isComputeAnswer, signal, traceId, budgetMs),
        toolMask: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.toolMask, request, isToolMaskAnswer, signal, traceId, budgetMs),
        planCompute: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.planCompute, request, isPlanComputeAnswer, signal, traceId, budgetMs),
        replyRender: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.replyRender, request, isReplyRenderAnswer, signal, traceId, budgetMs),
        releaseAdmit: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.releaseAdmit, request, isReleaseAdmitAnswer, signal, traceId, budgetMs),
        release: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.release, request, isReleaseAnswer, signal, traceId, budgetMs),
        erasureKeepPart: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureKeepPart, request, isErasurePartAnswer, signal, traceId, budgetMs),
        erasureKeep: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureKeep, request, isErasureKeepAnswer, signal, traceId, budgetMs),
        erasureHandles: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureHandles, request, isErasureHandlesAnswer, signal, traceId, budgetMs),
        erasureRewrite: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureRewrite, request, isErasureRewriteAnswer, signal, traceId, budgetMs),
        erasureOthers: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureOthers, request, isErasurePartAnswer, signal, traceId, budgetMs),
        erasureReseal: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureReseal, request, isErasureResealAnswer, signal, traceId, budgetMs),
        erasureForget: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.erasureForget, request, isErasureForgetAnswer, signal, traceId, budgetMs),
        identityStep: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityStep, request, isIdentityStepAnswer, signal, traceId, budgetMs),
        identityStage: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityStage, request, isIdentityStageAnswer, signal, traceId, budgetMs),
        identityClasses: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityClasses, request, isIdentityClassesAnswer, signal, traceId, budgetMs),
        identityArchives: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityArchives, request, isIdentityArchivesAnswer, signal, traceId, budgetMs),
        identityUnlinked: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityUnlinked, request, isIdentityUnlinkedAnswer, signal, traceId, budgetMs),
        identityRuntime: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityRuntime, request, isIdentityRuntimeAnswer, signal, traceId, budgetMs),
        identityList: (request, signal, traceId, budgetMs) => call(MASKER_PATHS.identityList, request, isReplyRenderAnswer, signal, traceId, budgetMs),
        places: () => declared,
    });
}
