// POST /v1/projects/{projectId}/spaces/{spaceId}/memories, ingestMemory: the sealed form of the ingest. The client seals its clear text for
// the masker's ingress key, and the core, which cannot open it, carries it on; served on the public listener
// (services/core/src/http/application.ts), it takes a bound session or an API key, in one order, each step in the key's form. Every refusal
// that costs no statement comes first -- the bearer before the body, the operation's key, the proof and the envelope's header
// (services/core/src/http/envelopeProof.ts) --; then ONE statement of the facts and of what the masker's call carries
// (services/core/src/repositories/sealedIngestFacts.ts), the proof verified and the write gate decided once, in memory; the masker's call,
// given the request's time left less AFTER_THE_CALL_MS; and ONE statement through the binding's door (ingestWrite.ts, enqueueAdmitted): two
// statements, four round trips and one call to the masker the first time (tools/sealed/sealedIngest.test.ts holds the order, its answers
// and its counts). Nothing here opens or logs what the envelope holds: what the core carries on is the masker's masked form, and what the
// recognition missed stays as text. The outcome names codes and the job's id.

import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import {
    END_USER_FORMAT, administersProject, decideSpaceWrite, delegatedNamespace, keyCallerOf, type ApiKeyCaller, type MemoryReader, type SpaceReadCaller, type SpaceWriteFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import {
    DOCUMENT_ID, DOCUMENT_PAGE_HEADER, PAGES_FOLLOW, PAGES_FOLLOW_HEADER, RECORD_ISSUES_MOST, REPLACES_HEADER, maskedIngestBody, readDocumentPage, selectorParts, type CallContext,
    type IngestMaskAnswer, type NamedPage, type MaskingProfile, type TypedContract, type TypedSelector, type Vetoes, type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import { configuredOrigins, envelopeBytesOf, readEnvelope, type EnvelopeHeader } from '../../../../packages/seal/src/index.ts';
import { READ_CONE_WRITE, unknownMember } from '../../../../packages/surface/src/index.ts';
import type { IngestRejection } from '../ingest/contract.ts';
import { typedFieldsOf, typedRecordRead } from '../ingest/document/records.ts';
import { isApiKeyBearer, proveApiKey, type ApiKey, type ApiKeyProof } from '../keys/apiKeys.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalAnswer } from '../masker/refusals.ts';
import type { MaskedActor } from '../repositories/maskedIngest.ts';
import {
    readSealedIngestFacts, readSealedIngestFactsUnderApiKey, type CarriedWrap, type DocumentSession, type NamedJob, type SelectedVersion,
} from '../repositories/sealedIngestFacts.ts';
import type { GateCandidate } from '../repositories/spaceCandidates.ts';
import { copiedOf, type CopiedColumn, type CopyLevels } from '../repositories/copiedMaterial.ts';
import { readFactsOfWrite, replacedSpaces } from '../search/readerView.ts';
import { SpaceWriteFactsFailure } from '../repositories/spaceWriteFacts.ts';
import { keyOf } from '../repositories/writtenKeys.ts';
import type { SessionProof } from '../session/ports.ts';
import type { SessionReader } from '../session/sessions.ts';
import {
    edgeCredentialOnly, internal, maskerDeadline, maskerUnavailable, pastAppRate, rateLimited, refusedProof, refusedSessionOrKey, statementFailure, thrown, unauthorized,
} from './answers.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { ENVELOPE_PROOF_HEADER, refusedEnvelopeProof, verifiedChosenKey, verifiedEnvelopeKey, type EnvelopeProofHeld } from './envelopeProof.ts';
import { readIngestBody } from './ingestBody.ts';
import { idempotencyKeyDigest, readIdempotencyKey } from './ingestOperation.ts';
import { answeredWrite, documentLine, documentNamed, failedWrite, mintIngestJobId, refusedWrite } from './ingestRoute.ts';
import { enqueueAdmitted, fingerprintUnder, MaskedEnqueueFailure } from './ingestWrite.ts';
import { jobLocation } from './jobRoute.ts';
import { invalidRequest, problem, refused, refusedEnvelope, type ProblemAnswer } from './problem.ts';
import { presentedBearer } from './requestHeaders.ts';
import { holdsUnstorableText, type Handler, type RouteAnswer, type RouteRequest } from './server.ts';

export type SealedIngestRouteOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    /** The channel to the masker, on mTLS. */
    readonly masker: Pick<MaskerChannel, 'ingestMask' | 'ingestFingerprint'>;
    /** The configured canonical origins an `htu` is compared with. */
    readonly origins: readonly string[];
    /** The kids of the ingress keys the core serves (certificatesRoute.ts, servedIngressKids): an envelope sealed to another is refused unread. */
    readonly ingress: ReadonlySet<string>;
    /** Epoch milliseconds: `Date.now` unless given. */
    readonly now?: () => number;
    readonly decide?: typeof decideSpaceWrite;
    readonly mintJobId?: () => string;
    /** The limits per client, this replica's (credentialLimits.ts, sealed_ingest): none, and nothing is limited. */
    readonly limiter?: CredentialLimiter;
};

/**
 * What the route keeps of a request's time for its own work after the masker's call -- the second statement and the answer -- and so does not
 * give the call: at rest that work takes milliseconds, 11 to 13 ms for both statements measured on the route. Provisional, to the final benchmark.
 */
export const AFTER_THE_CALL_MS = 1_000;

/**
 * The largest class a sealed ingest's payload takes (packages/seal, envelopePlaintext), 8 MiB: a payload as long as a body of the ingest's
 * 10 MiB holds, whose content the masker then refuses past its units, content_too_long, as it refuses every content past them.
 */
export const SEALED_INGEST_LARGEST_CLASS = 2 ** 23;
/** The most bytes a sealed ingest's body holds: an envelope of the largest class, its protected header at its most. */
export const SEALED_INGEST_BODY_LIMIT_BYTES = envelopeBytesOf(SEALED_INGEST_LARGEST_CLASS);

const wireOf = (wrap: CarriedWrap): WireWrap => ({ purpose: wrap.purpose as WireWrap['purpose'], space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: wrap.blob });

/** The refusals of an envelope's time, its window read on the masker's clock, which is the core's. */
const ENVELOPE_CLOCK_CODES: ReadonlySet<string> = new Set(['envelope_not_yet_valid', 'envelope_expired']);

/**
 * A refusal of the masker's, or its absence, as the route answers it. An envelope refused for its time carries the Date of the core's clock,
 * `now`, as a stale proof's answer does (answers.ts, refusedProof), by which a client whose clock is off corrects it once and seals again:
 * the Date the platform stamps is the host's, which a deployment keeps the core's clock but nothing here makes so.
 */
function maskerFailure(error: unknown, now: () => number): RouteAnswer {
    if (error instanceof MaskerUnavailable) return maskerUnavailable('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalAnswer(error.refusal);
        if (answer.kind === 'unavailable') return maskerUnavailable(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        // A defect of the core's: the detectors of an exchange by mistake, 500 and the alarm its outcome is, and they join no table.
        if (answer.kind === 'defect') return internal({ maskerRefusal: error.refusal });
        if (ENVELOPE_CLOCK_CODES.has(answer.code)) return { ...problem(answer.code, {}, { date: new Date(now()).toUTCString() }), outcome: { refusal: error.refusal } };
        // A record's member its contract does not hold comes by its place alone, said as every unknown member is (unknownMember).
        const issues = error.issues?.map((issue) => (issue.position === undefined ? issue : { ...issue, message: unknownMember(issue.position) })) ?? answer.issues;
        return refused(answer.code, issues === undefined || issues === null ? {} : { issues }, { refusal: error.refusal });
    }
    return thrown(error);
}

/**
 * What the contract refuses of the masker's answer. What the client sent and the contract holds is the client's to correct: a page's provenance that names half a page,
 * pointed at the member the client sent, a text no row can hold, and a memory id of the reserved form, which the masker refuses first, 400 as the masked form answers
 * them. Anything else says the masker answered what the contract does not take: 500, the alarm.
 */
function refusedAnswer(answer: ProblemAnswer): RouteAnswer {
    const body = answer.body as { readonly code?: string; readonly issues?: ReadonlyArray<{ readonly path?: string }> };
    if (body.code === 'memory_id_reserved') return answer;
    const path = body.issues?.[0]?.path ?? '';
    if (path === '/source/content') return answer;
    if (!path.startsWith('/metadata')) return internal({ maskerAnswer: 'refused_by_the_contract' });
    return { ...answer, body: { ...body, issues: body.issues?.map((issue) => ({ ...issue, path: issue.path?.replace(/^\/metadata/, '/provenance') })) } };
}

/** What the first statement vouched for, in either form, as the rest of the route reads it. */
type Credentialed = {
    /** Who the second statement writes as: the session's subject, or the key's lineage in its app's namespace or its end user's. */
    readonly actor: MaskedActor;
    /**
     * Who it reads as, its read rule's: the subject, or the key's namespace with its two cones, what a memory the write replaces is read
     * under, in the Spaces its request gate admits, none for a key given neither search nor chat (readerView.ts, replacedSpaces).
     */
    readonly reader: MemoryReader;
    /** The call's context's subject, the masker's to name: the session's, or the key's lineage, the actor its jobs record. */
    readonly subject: string;
    /** The key the write gate holds a key to; none for a session, whose facts were read for its subject. */
    readonly caller?: ApiKeyCaller;
    readonly clientKey: EcPublicJwk;
    readonly facts: SpaceWriteFacts;
    readonly incarnationId: string | null;
    readonly roots: readonly CarriedWrap[];
    readonly epochKeys: readonly CarriedWrap[];
    readonly job: NamedJob | null;
    readonly known: ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
    /** The project's vetoes the first statement read beside the generation: no join the masking makes crosses one. */
    readonly vetoes: Vetoes;
    /** The identity's published generation the first statement read, which a name saved does not move: what the masking's stamp names. */
    readonly registryGeneration: number;
    /** The project's masking profile the first statement read beside it: what the masking runs under and its stamp names. */
    readonly maskingProfile: MaskingProfile;
    /** The project's erasure mark the first statement read, before the masking: carried to the second, which the page's held job names. */
    readonly erasureMark: number | null;
    /** The receipt's ticket the first statement took, before the masking, what orders the write; none where a job has the key. */
    readonly receiptTicket: number | null;
    /** The session of the document the request's page names, where the core holds it: what the masking names. */
    readonly documentSession: DocumentSession | null;
    /** The writer's candidate of the Space of the memory the request names as replaced (sealedIngestFacts.ts); none where it names none. */
    readonly candidates: readonly GateCandidate[] | null;
    /** Who the read gate decides those and the copied tags' holders for: the subject, or the key, its read cone none in an end user's name, as a read's. */
    readonly readCaller: SpaceReadCaller;
    /** The version a typed write's selector names, read where no job names the operation (sealedIngestFacts.ts, selectedColumn). */
    readonly typed: SelectedVersion | null;
    /** What the write's copied tags read, where no job names it (copiedMaterial.ts), and the writer's levels the masker reads them under. */
    readonly copied: CopiedColumn | null;
    readonly levels: CopyLevels;
    /** A key's app and its requests a minute, which its request is limited by beside the key's own (credentialLimits.ts, takeApp); none for a session. */
    readonly app: Pick<ApiKey, 'appId' | 'requestsPerMinute'> | null;
};

/** Whether the masked provenance's page is the one the header named: its document, its number and its version's id, or none of a page sent alone. */
function namesThePage(provenance: { readonly sourceDoc: string; readonly pageNumber: number; readonly version?: { readonly id: string } } | null, named: NamedPage): boolean {
    return provenance !== null && provenance.sourceDoc === named.sourceDoc && provenance.pageNumber === named.pageNumber && (provenance.version?.id ?? null) === named.version;
}

/** What the credential's first statement and the envelope's proof decided: the write's credential, or the 401 that ends the request. */
type Vouched = { readonly ok: true; readonly credentialed: Credentialed } | { readonly ok: false; readonly answer: RouteAnswer };

/** What the first statement and the proof's verification read of the request. */
type FirstStatement = {
    readonly header: EnvelopeHeader;
    readonly held: EnvelopeProofHeld;
    readonly compact: string;
    readonly scope: { readonly projectId: string; readonly clusterId: string };
    readonly digest: string;
    readonly endUser: string | undefined;
    /** The memory the request names as replaced, its document, or none: what the first statement reads its writer's candidates for. */
    readonly replaces: string | undefined;
    /** The page the request's GB-Document-Page names, or none. */
    readonly page: NamedPage | null;
    /** A typed write's selector, its envelope header's, or none. */
    readonly selected: TypedSelector | null;
    /** The tags the write's payload copies, its envelope header's, each once; none, empty. */
    readonly copies: readonly string[];
};

/** The ingest's sealed form, ingestMemory. */
export function createSealedIngestRoute(options: SealedIngestRouteOptions): Handler {
    const { database, reader, masker } = options;
    const origins = configuredOrigins(options.origins);
    const now = options.now ?? Date.now;
    const decide = options.decide ?? decideSpaceWrite;
    const mintJobId = options.mintJobId ?? mintIngestJobId;

    /** A session's form: its row's keys, the current one or the previous one inside the overlap; an unbound session is the edge's. */
    async function underSession(db: ReturnType<DatabaseHandle['forRequest']>, first: FirstStatement, proof: SessionProof): Promise<Vouched> {
        const read = await readSealedIngestFacts(db, first.scope, proof, first.digest, first.page, first.replaces ?? null, first.selected, first.copies);
        if (read.session === null) return { ok: false, answer: unauthorized('no_live_session') };
        const keys = read.session.key;
        if (keys === undefined || keys.profile !== 'bound') return { ok: false, answer: edgeCredentialOnly() };
        const clientKey = verifiedEnvelopeKey(first.held, first.compact, first.header.iat, keys, now());
        if (clientKey === null) return { ok: false, answer: unauthorized('client_proof_invalid') };
        // An administrator's session works on the administration and the reads alone: the data plane's 403, to its proven holder.
        if (read.session.use !== 'data') return { ok: false, answer: refused('data_session_required') };
        const { subject } = read.session;
        return {
            ok: true,
            credentialed: {
                actor: { kind: 'subject', subject, session: proof }, reader: { kind: 'subject', subject }, subject, clientKey,
                facts: read.facts, incarnationId: read.incarnationId, roots: read.roots, epochKeys: read.epochKeys, job: read.job, known: read.known, vetoes: read.vetoes,
                registryGeneration: read.registryGeneration, maskingProfile: read.maskingProfile, erasureMark: read.erasureMark, receiptTicket: read.receiptTicket, documentSession: read.documentSession,
                candidates: read.candidates, readCaller: { kind: 'subject', subject }, typed: read.typed, copied: read.copied, levels: { key: null, app: null, host: null },
                app: null,
            },
        };
    }

    /**
     * A key's form: the key bound to the client's key the proof's kid names, whose JWK its row holds and nothing else verifies with --
     * a key's rotation is a new key, its own bearer, and no overlap of client's keys is a key's --; its namespace its app's, or its end
     * user's, as the statement composed it from the rows it read and the job carries it, never a subject's.
     */
    async function underKey(db: ReturnType<DatabaseHandle['forRequest']>, first: FirstStatement, proof: ApiKeyProof, calledWith: RouteRequest['calledWith']): Promise<Vouched> {
        const read = await readSealedIngestFactsUnderApiKey(db, first.scope, proof, first.digest, first.page, first.endUser, first.replaces ?? null, first.selected, first.copies);
        if (read.key === null) return { ok: false, answer: unauthorized(read.reason) };
        const clientKey = verifiedChosenKey(first.held, first.compact, read.clientKey.jwk);
        if (clientKey === null) return { ok: false, answer: unauthorized('client_proof_invalid') };
        calledWith?.(read.key.keyId);
        // The namespace the statement composed from the rows it read: none of hers where no row of the key's app holds her, and nothing is written.
        if (read.owner === null) return { ok: false, answer: refused('end_user_not_found') };
        const { key } = read;
        const owner = delegatedNamespace(read.owner).namespace;
        const caller: ApiKeyCaller = { kind: 'api_key', projectId: key.projectId, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, operations: key.operations };
        const reader = delegatedNamespace(read.owner, { spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClear: key.readClear });
        return {
            ok: true,
            credentialed: {
                actor: { kind: 'api_key', proof, appId: key.appId, owner }, reader, subject: key.lineageId, clientKey, caller,
                facts: read.facts, incarnationId: read.incarnationId, roots: read.roots, epochKeys: read.epochKeys, job: read.job, known: read.known, vetoes: read.vetoes,
                registryGeneration: read.registryGeneration, maskingProfile: read.maskingProfile, erasureMark: read.erasureMark, receiptTicket: read.receiptTicket, documentSession: read.documentSession,
                candidates: read.candidates, readCaller: keyCallerOf(key, read.owner.kind), typed: read.typed, copied: read.copied, levels: key.clear,
                app: key,
            },
        };
    }

    return Object.freeze({
        bodyLimitBytes: SEALED_INGEST_BODY_LIMIT_BYTES,
        media: 'application/jose' as const,
        refuseUnread(headers): RouteAnswer | null {
            const bearer = refusedSessionOrKey(headers);
            if (bearer !== null) return bearer;
            const key = readIdempotencyKey(headers);
            if (!key.ok) return refused(key.reason);
            // No proof, whatever the body: its bound's bytes are not read for a refusal the request alone decides.
            return headers[ENVELOPE_PROOF_HEADER] === undefined ? refusedProof('client_proof_missing', now()) : null;
        },
        async handle({ target, headers, params, bytes, signal, traceId, timeLeft, timeGiven, calledWith }): Promise<RouteAnswer> {
            const earlier = refusedSessionOrKey(headers);
            if (earlier !== null) return earlier;
            const bearer = presentedBearer(headers) as string;
            const keyed = isApiKeyBearer(bearer);
            const key = readIdempotencyKey(headers);
            if (!key.ok) return refused(key.reason);
            const projectId = params.projectId as string;
            const clusterId = params.spaceId as string;
            // A GB-End-User is an API key's alone (packages/surface/src/parameters.ts), of an end user's grammar, before any statement.
            const named = headers['gb-end-user'];
            if (named !== undefined && !keyed) return invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'end_user_of_a_key' }]);
            if (named !== undefined && (typeof named !== 'string' || !END_USER_FORMAT.test(named))) return invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'malformed_end_user' }]);
            const endUser = named as string | undefined;
            // The document's page the request names, of its grammar, before any statement: what the first statement reads its session by.
            const pageHeader = headers[DOCUMENT_PAGE_HEADER];
            const page = pageHeader === undefined ? null : readDocumentPage(pageHeader);
            if (pageHeader !== undefined && page === null) return invalidRequest([{ in: 'header', name: DOCUMENT_PAGE_HEADER, code: 'malformed_document_page' }]);
            // A document's page and an end user together, before any statement, as a document refuses an end user: a document is its
            // app's, and its pages' session no end user's.
            if (page !== null && endUser !== undefined) return invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'end_user_with_a_page' }]);
            // The memory the payload names as replaced, of its grammar, before any statement: what the first statement reads its writer's candidates for.
            const replaces = headers[REPLACES_HEADER];
            if (replaces !== undefined && (typeof replaces !== 'string' || !DOCUMENT_ID.test(replaces))) return invalidRequest([{ in: 'header', name: REPLACES_HEADER, code: 'malformed_replaces' }]);
            const held = refusedEnvelopeProof({ headers, target, origins });
            if ('refusal' in held) return held.refusal === 'end_user_mismatch' ? refused('end_user_mismatch') : refusedProof(held.refusal, now());
            const compact = bytes === undefined ? '' : Buffer.from(bytes).toString('latin1');
            const envelope = readEnvelope(compact, options.ingress);
            if (!envelope.ok) return refusedEnvelope(envelope.code);
            const { header } = envelope;
            // The header against the request, the credential and the key: a quick refusal, the comparison that holds being the masker's,
            // on what the core authenticated, never the header's own word.
            if (header.ws !== projectId || header.sp.length !== 1 || header.sp[0] !== clusterId || header.op !== 'ingest') return refused('envelope_header_mismatch');
            // The credential as a statement compares it: a session's digest, or a key's with the thumbprint the proof's kid names.
            const sessionProof = keyed ? null : reader.prove(bearer, null);
            const keyProof = keyed ? proveApiKey(bearer, held.read.header.kid, now()) : null;
            const tokenHash = (keyProof ?? sessionProof)?.tokenHash;
            if (tokenHash === undefined) return unauthorized('malformed_bearer');
            if (header.sid !== tokenHash) return refused('session_mismatch');
            const digest = idempotencyKeyDigest(key.key);
            if (header.idk !== undefined && idempotencyKeyDigest(header.idk) !== digest) return refused('idempotency_key_mismatch');
            const db = database.forRequest(signal, timeLeft);
            const scope = { projectId, clusterId };
            // A typed write's selector, of its form since the envelope was read: what the first statement reads its version by.
            const selected = selectorParts(header.sel);
            const first: FirstStatement = {
                header, held: held.read, compact, scope, digest, endUser, page, replaces: replaces as string | undefined,
                selected: selected === null ? null : { id: selected.typeId, version: selected.version }, copies: header.cpy ?? [],
            };
            let vouched: Vouched;
            try {
                vouched = keyProof !== null ? await underKey(db, first, keyProof, calledWith) : await underSession(db, first, sessionProof as SessionProof);
            } catch (error) {
                return error instanceof SpaceWriteFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (!vouched.ok) return vouched.answer;
            const { credentialed: read } = vouched;
            // Limited as the client -- its credential and the client's key the envelope's proof verified with --, once that proof verified and before
            // any call to the masker: a hostile client's requests past its limit cost the masker nothing.
            const limited = options.limiter?.take(limitedAs(bearer, held.read.header.kid), 'sealed_ingest');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            const pastApp = read.app === null ? null : pastAppRate(options.limiter, read.app);
            if (pastApp !== null) return pastApp;
            const { facts, clientKey } = read;
            // No epoch to compare yet: the client names none, and the current one is what the call carries. The gate decides the rest, once.
            const suppliedEpoch = facts.cluster?.currentEpoch ?? 0;
            const decision = read.caller === undefined
                ? decide(facts, { suppliedEpoch })
                : decide(facts, { suppliedEpoch, caller: read.caller, projectId, spaceId: clusterId });
            if (!decision.allowed && decision.reason === 'not_a_member' && read.caller?.readSpaceIds.includes(clusterId) === true) return refused('not_a_member', { detail: READ_CONE_WRITE });
            if (!decision.allowed) return refusedWrite({ reason: decision.reason, ...(decision.currentEpoch === undefined ? {} : { currentEpoch: decision.currentEpoch }) } as IngestRejection);
            // An admitted write read a live project, and so its row of the erasure mark: none is a broken database, and no masker is asked.
            if (read.erasureMark === null) return internal({ failure: 'no_erasure_mark' });
            // A typed write's version, before the masker: one the catalog does not hold, one no administrator declared, one closed. A retry
            // the job names is matched by its fingerprint below, whatever the version's state since.
            let contract: TypedContract | null = null;
            if (first.selected !== null && read.job === null) {
                if (read.typed === null) return refused('type_not_found');
                if (read.typed.origin !== 'declared') return refused('type_not_declared');
                if (read.typed.state !== 'open') return refused('type_closed');
                contract = {
                    typeId: first.selected.id, version: first.selected.version, typeName: read.typed.typeName,
                    // What the masker holds a record to: each field's name, kind, whether it is required and its default; its description is the catalog's.
                    fields: read.typed.fields.map((f) => ({ name: f.name, type: f.type, required: f.required, ...(f.default === undefined ? {} : { default: f.default }) })),
                    // The fields of its unit's key, and how the type's rows write them: each value one writing in every record.
                    key: keyOf(read.typed, read.typed.written),
                };
            }
            const context: CallContext = {
                subject: read.subject, workspace: projectId, spaces: [clusterId], operation: 'ingest', phase: 'create', sid: tokenHash, currentEpoch: decision.currentEpoch, clientKey,
            };
            // A key's F under the namespace it writes in: the operation asked for another end user is another request (ingestWrite.ts).
            const { actor } = read;
            const fingerprintOf = (f: string) => (actor.kind === 'api_key' ? fingerprintUnder(f, actor.owner) : f);
            const roots = read.roots.map(wireOf);
            const proofText = headers['gb-envelope-proof'] as string;
            // The time the masker's call is given, in whole milliseconds; none left, and the call is not made. With it, what a call is given whose
            // request spent none of its time before it: what the masker weighs a page's own work against (FULL_BUDGET_HEADER).
            const budgetMs = Math.floor(timeLeft() - AFTER_THE_CALL_MS);
            if (budgetMs < 1) return maskerDeadline('deadline_passed');
            const fullMs = timeGiven === undefined ? undefined : Math.max(budgetMs, Math.floor(timeGiven() - AFTER_THE_CALL_MS));
            if (read.job !== null) {
                // The retry: the operation asked again, past the envelope's life or not. No NER, no epoch key, no second statement.
                let fingerprint;
                try {
                    fingerprint = await masker.ingestFingerprint({ envelope: compact, proof: proofText, context, roots }, signal, traceId, budgetMs);
                } catch (error) {
                    return maskerFailure(error, now);
                }
                if (fingerprint.idempotencyKeyDigest !== digest) return refused('idempotency_key_mismatch');
                if (fingerprintOf(fingerprint.fingerprint) !== read.job.requestFingerprint) return refused('idempotency_key_reused', {}, { refusal: 'idempotency_key_reused', jobId: read.job.jobId });
                return {
                    status: 202, headers: { location: jobLocation(projectId, read.job.jobId) },
                    body: {
                        status: 'Accepted', jobId: read.job.jobId, state: read.job.state, repeated: true, ...documentNamed(read.job.documentId, read.job.version),
                        ...(read.job.replacement === null ? {} : { replacement: read.job.replacement }),
                    },
                    outcome: { jobId: read.job.jobId, repeated: true, ...documentLine(read.job.documentId, read.job.version) },
                };
            }
            let masked: IngestMaskAnswer;
            try {
                const session = read.documentSession === null ? {} : {
                    session: { id: read.documentSession.id, erasureMark: read.erasureMark, ...(read.documentSession.last ? { last: true as const } : {}) },
                };
                // The tags the write copies, each holder whose Space the request's gate admits its writer to, as a read naming it would, and
                // whose row the kernel decides it reads in clear: what the masker makes their values by.
                const gate = { facts: readFactsOfWrite(projectId, read.facts, read.incarnationId, read.readCaller), caller: read.readCaller };
                const copied = copiedOf(read.copied, read.reader, gate, read.levels);
                masked = await masker.ingestMask({
                    envelope: compact, proof: proofText, context, roots, epochKeys: read.epochKeys.map(wireOf), knownIdentities: read.known, vetoes: read.vetoes,
                    registryGeneration: read.registryGeneration, profile: read.maskingProfile,
                    ...session,
                    ...(contract === null ? {} : { contract }),
                    ...(copied === undefined ? {} : { copied }),
                }, signal, traceId, budgetMs, fullMs);
            } catch (error) {
                return maskerFailure(error, now);
            }
            if (masked.idempotencyKeyDigest !== digest) return refused('idempotency_key_mismatch');
            const body = maskedIngestBody(masked);
            // The boundary reads a JSON body for this; an envelope it cannot: what the client sealed comes back here, a NUL a row cannot hold among it.
            if (holdsUnstorableText(body)) return refused('unstorable_text');
            const reading = readIngestBody(body, false, first.copies);
            if (!reading.ok) return refusedAnswer(reading.answer);
            // The page the request named is the page the masked provenance names, or nothing of it is written: a session is its document's alone.
            if (page !== null && !namesThePage(reading.request.provenance.page, page)) return invalidRequest([{ in: 'header', name: DOCUMENT_PAGE_HEADER, code: 'page_mismatch' }]);
            // The memory the request named as replaced is the one the masked request names, or none of either: its candidates were read for it.
            if ((reading.request.replaces?.document ?? undefined) !== first.replaces) return invalidRequest([{ in: 'header', name: REPLACES_HEADER, code: 'replaces_mismatch' }]);
            // A typed write's records are of the version its header named, or the write holds none: its contract was read for that one.
            const answered = reading.request.typed?.type ?? null;
            if (answered?.id !== first.selected?.id || answered?.version !== first.selected?.version) return internal({ maskerAnswer: 'refused_by_the_contract' });
            // Its records held to its third stage's rules (records.ts, typedRecordRead), the day its receipt's: one it would not write -- its key past
            // its bound, a value's subjects past theirs -- refused with its path, never dropped after a 202. A period's interval is one width any day.
            const typed = reading.request.typed;
            if (typed !== undefined && read.typed !== null) {
                const personal = masked.tier3Tags.filter((mark) => mark.personal).map((mark) => mark.tag);
                const day = new Date(now()).toISOString().slice(0, 10);
                const issues = typed.records.flatMap((record, i) => {
                    const held = typedRecordRead(read.typed!, typedFieldsOf(record), personal, day);
                    return 'refused' in held ? [{ path: `/records/${i}/${held.refused.field}`, code: held.refused.code }] : [];
                });
                if (issues.length > 0) return refused('records_invalid', { issues: issues.slice(0, RECORD_ISSUES_MOST) });
            }
            if (read.incarnationId === null) return internal({ failure: 'no_incarnation' });
            // A statement that found no job took a ticket: none here is a defect of the read.
            if (read.receiptTicket === null) return internal({ failure: 'no_receipt_ticket' });
            const { job } = reading;
            const sealed = { ...reading.sealed, fingerprint: fingerprintOf(reading.sealed.fingerprint) };
            // A job written before a credential's closure or a bar stands: what they close is credentials.
            try {
                const written = await enqueueAdmitted(db, actor, {
                    scope, request: reading.request, body: job, sealed, idempotencyKeyDigest: digest, jobId: mintJobId(), at: new Date(now()), projectIncarnationId: read.incarnationId,
                    // A hint of when a brief is asked for: nothing is refused for it, whatever it holds.
                    pagesFollow: headers[PAGES_FOLLOW_HEADER] === PAGES_FOLLOW,
                    erasureMark: read.erasureMark, registryGeneration: read.registryGeneration, receiptTicket: read.receiptTicket, host: null, reader: read.reader,
                    administered: administersProject(read.facts, actor.kind === 'subject' ? 'subject' : 'api_key'),
                    replacedIn: replacedSpaces(projectId, read.facts, read.incarnationId, read.candidates, read.readCaller),
                });
                return answeredWrite(written, projectId);
            } catch (error) {
                return error instanceof MaskedEnqueueFailure ? failedWrite(error) : thrown(error);
            }
        },
    });
}
