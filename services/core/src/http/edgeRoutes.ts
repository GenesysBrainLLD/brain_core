// The edge's internal operations at the core: what the masker's edge asks on the internal
// listener's mTLS for a client that does not seal, for the masker's service identity alone (packages/masker-wire, SERVICE_IDENTITY), any
// other peer refused before the body, as ingestRoute.ts does. Each reads the edge credential by the SHA-256 of its bearer, which the
// masker never forwards, in ONE statement (repositories/edgeAdmission.ts): internalEdgeAdmit, the admission,
// the write gate decided once and its ticket (admissionTicket.ts) carrying the project's erasure mark to the page's held job;
// internalEdgeGetJob, the job its subject sees; internalEdgeCredential, the credential alone, read by the hosted MCP before a method no
// other call admits, so that a dead or foreign credential is 401 there too; internalEdgeListSpaces, the Spaces its subject may read
// (spacesRoute.ts). Each 200 names the caller the edge counts the call against (packages/masker-wire, EdgeCaller), so that every call of
// an MCP host is held to its app's limit. A digest is worth its bearer to whoever holds the masker's identity: a public route refuses one
// presented as a bearer (answers.ts), and the internal listener is the internal network's (application.ts). edgeRoutes.test.ts holds each.

import { administersProject, decideSpaceWrite } from '../../../../packages/kernel-authorization/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import {
    CALL_KEYS_MOST, COPIES_MOST, MAX_PAGE_NUMBER, MAX_TICKET_CHARACTERS, SERVICE_IDENTITY, documentPageText, isEdgeAdmitRequest, isEdgeCredentialRequest, isEdgeJobRequest, isEdgeSpacesRequest,
    readDocumentPage, type EdgeAdmitAnswer, type EdgeAdmitRequest, type EdgeCaller, type EdgeCredentialAnswer, type EdgeJobAnswer,
} from '../../../../packages/masker-wire/src/index.ts';
import { presentedDigest } from '../bearer/bearerSecret.ts';
import type { IngestRejection } from '../ingest/contract.ts';
import { EdgeCredentialReadFailure, readEdgeAdmission, readEdgeCredential, readEdgeJob } from '../repositories/edgeAdmission.ts';
import { IngestJobReadFailure } from '../repositories/ingestJobs.ts';
import { readEdgeSpaces, SpaceReadFactsFailure } from '../repositories/spaceReadFacts.ts';
import { SpaceWriteFactsFailure } from '../repositories/spaceWriteFacts.ts';
import { hostDigestOf, hostDigestRootOf, mintTicket, ticketHolds, ticketNames, verifyTicket, type TicketKey } from './admissionTicket.ts';
import { readFactsOfWrite, replacedSpaces } from '../search/readerView.ts';
import { copiedOf } from '../repositories/copiedMaterial.ts';
import { internal, statementFailure, thrown, unauthorized } from './answers.ts';
import { countStructure, twice, type StructureBudget } from './bodyStructure.ts';
import { documentLine, documentNamed, refusedWrite } from './ingestRoute.ts';
import { JOB_RETRY_AFTER_SECONDS, asksLaterStages, jobAnswer } from './jobRoute.ts';
import { invalidRequest, refused } from './problem.ts';
import { TICKET_LIFETIME_SECONDS, type Handler, type RouteAnswer } from './server.ts';
import { readableAnswer } from './spacesRoute.ts';

/** The most bytes of the body of a job's read, a credential's or the Spaces': a digest, an audience, a scope and a field list. */
export const EDGE_CALL_BODY_LIMIT_BYTES = 2048;

/** Twice the structure of the largest body those calls take: one object, the job read's list of fields. */
const EDGE_CALL_STRUCTURE: StructureBudget = Object.freeze({ depth: 4, values: 64, keys: 16 });

/**
 * The largest admission the masker sends (services/masker/src/edge/work.ts, edgeIngest), each member with room for its longest there: a call of the hosted
 * MCP's, by CALL_KEYS_MOST keys, which take more room than one of a client's, never beside them; the first admission's ticket handed back; a page of a
 * version, which takes more room than the memory a write replaces, never beside it, and COPIES_MOST tags, each of the longest type and counter. What an
 * admission's body is bounded by, its bytes and, twice over, its structure; the channel's grammar (packages/masker-wire, isEdgeAdmitRequest) holds no id and
 * no page's name to a length, and would take a larger one.
 */
export const LARGEST_EDGE_ADMISSION = Object.freeze({
    credentialDigest: 'f'.repeat(64), audience: 'edge-mcp', projectId: 'p'.repeat(115), spaceId: 's'.repeat(128), operation: 'ingest',
    sameCall: Array.from({ length: CALL_KEYS_MOST }, (_, n) => ({ keyDigest: String(n).padStart(64, 'f'), memories: ['0'.repeat(32), 'f'.repeat(32)] })),
    priorTicket: 't'.repeat(MAX_TICKET_CHARACTERS), page: { sourceDoc: `pdf_${'f'.repeat(16)}`, pageNumber: MAX_PAGE_NUMBER, version: 'f'.repeat(32) },
    copies: Array.from({ length: COPIES_MOST }, (_, n) => `[ADDRESS_${String(n).padStart(16, '0')}_999999]`),
} satisfies EdgeAdmitRequest);
const LARGEST_EDGE_ADMISSION_BYTES = Buffer.from(JSON.stringify(LARGEST_EDGE_ADMISSION), 'utf8');
const EDGE_ADMISSION_STRUCTURE = twice(countStructure(LARGEST_EDGE_ADMISSION_BYTES).count);

export type EdgeRoutesOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The core's key of the admission's tickets (admissionTicket.ts, ticketKeyOf), and of the hosts' digests' root derived from it. */
    readonly ticketKey: TicketKey;
    /** Epoch milliseconds: the instant the credential must hold at, and the ticket's start. `Date.now` unless given. */
    readonly now?: () => number;
    /** The write gate: decideSpaceWrite, unless a test counts its calls. */
    readonly decide?: typeof decideSpaceWrite;
};

/** The masker's peer alone: any other, 401 before the body. */
export const notTheMasker = (peer: string | null): RouteAnswer | null => (peer === SERVICE_IDENTITY.masker ? null : unauthorized('no_service_identity'));

/** A credential the statement read none of: a bound one's digest, its own code; no live one, the one 401. */
export const noCredential = (bound: boolean): RouteAnswer => (bound ? refused('bound_credential_requires_request_proof') : unauthorized('no_live_session'));

/**
 * The caller the edge counts a call against (packages/masker-wire, EdgeCaller): the credential's subject; its host's app's limit, when the
 * credential is an MCP host's and its administrator set one, the edge's own otherwise; and the host, its family's client, which keys the
 * host's own bucket at the edge when its app keeps no limit, none for a REST child.
 */
export const callerOf = (subject: string, host: string | null, app: { readonly appId: string; readonly requestsPerMinute: number | null } | null): EdgeCaller => ({
    subject,
    limits: app === null || app.requestsPerMinute === null ? null : { appId: app.appId, requestsPerMinute: app.requestsPerMinute },
    host,
});

/** The edge's internal operations of an ingest, a job, a credential and the Spaces, by operationId. */
export function createEdgeRoutes(options: EdgeRoutesOptions): {
    readonly internalEdgeAdmit: Handler; readonly internalEdgeGetJob: Handler; readonly internalEdgeCredential: Handler; readonly internalEdgeListSpaces: Handler;
} {
    const { database, ticketKey } = options;
    const now = options.now ?? Date.now;
    const decide = options.decide ?? decideSpaceWrite;
    // Derived once, here: an admission keys its host's digest by its project from it in memory, no statement.
    const hostRoot = hostDigestRootOf(ticketKey);

    const internalEdgeAdmit: Handler = Object.freeze({
        bodyLimitBytes: LARGEST_EDGE_ADMISSION_BYTES.length,
        bodyStructure: EDGE_ADMISSION_STRUCTURE,
        refuseUnread: (_headers, peer) => notTheMasker(peer),
        async handle({ body, peer, signal }): Promise<RouteAnswer> {
            const stranger = notTheMasker(peer);
            if (stranger !== null) return stranger;
            if (!isEdgeAdmitRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const tokenHash = presentedDigest(body.credentialDigest);
            if (tokenHash === null) return invalidRequest([{ path: '/credentialDigest', code: 'invalid_body' }], 'invalid_body');
            // The page the edge read in the payload's provenance, held to the header's grammar, the sealed route's one copy of it.
            const page = body.page === undefined ? null : readDocumentPage(documentPageText({ ...body.page, version: body.page.version ?? null }));
            if (body.page !== undefined && page === null) return invalidRequest([{ path: '/page', code: 'invalid_body' }], 'invalid_body');
            const at = now();
            const scope = { projectId: body.projectId, clusterId: body.spaceId };
            // The edge's admission again of one request: its first ticket, of the core's MAC, live and of this scope and key, keeps its receipt
            // for its subject, which the statement reads; any other prior ticket is none, and the request takes a ticket of its own. The key of a call of the
            // hosted MCP's is its caller's, and compared in the statement, which reads her.
            const verified = body.priorTicket === undefined ? null : verifyTicket(ticketKey, body.priorTicket, at);
            const named = { projectId: scope.projectId, spaceId: scope.clusterId };
            const prior = verified?.ok === true && (body.sameCall === undefined ? ticketHolds(verified.ticket, { ...named, idempotencyKeyDigest: body.idempotencyKeyDigest })
                : ticketNames(verified.ticket, named)) ? verified.ticket : null;
            let read;
            try {
                // The memory the payload names as replaced, read in clear by the edge: the statement reads its subject's candidate of its Space.
                read = await readEdgeAdmission(database.forRequest(signal), scope, { tokenHash, at, audience: body.audience }, body.sameCall ?? body.idempotencyKeyDigest,
                    prior === null ? null : { subject: prior.sub, keyDigest: prior.idk }, page, body.replaces ?? null, body.copies ?? []);
            } catch (error) {
                return error instanceof SpaceWriteFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.credential === null) return noCredential(read.bound);
            const { facts } = read;
            // No epoch to compare yet: the masking seals under the current one, which the answer carries, and the enqueue compares.
            const decision = decide(facts, { suppliedEpoch: facts.cluster?.currentEpoch ?? 0 });
            if (!decision.allowed) return refusedWrite({ reason: decision.reason, ...(decision.currentEpoch === undefined ? {} : { currentEpoch: decision.currentEpoch }) } as IngestRejection);
            // An admitted write read a live project, and so its incarnation: none is a defect of the read.
            if (read.incarnationId === null || decision.currentEpoch === undefined) return internal({ failure: 'no_incarnation' });
            // And its row of the erasure mark: none is a broken database, and no ticket is minted.
            if (read.erasureMark === null) return internal({ failure: 'no_erasure_mark' });
            const exp = Math.floor(at / 1000) + TICKET_LIFETIME_SECONDS;
            const { credential } = read;
            // The statement's ticket; or, where it took none for a prior ticket of this subject, that ticket's; 0 where a job has the key.
            const rt = read.receiptTicket ?? (prior !== null && read.job === null && prior.sub === credential.subject ? prior.rt : 0);
            // That memory's Space where the request gate admits it, the one its enqueue reads it in, under the ticket's MAC.
            const caller = { kind: 'subject', subject: credential.subject } as const;
            const [replacedIn = null] = replacedSpaces(scope.projectId, facts, read.incarnationId, read.candidates, caller);
            const copied = copiedOf(read.copied, caller, { facts: readFactsOfWrite(scope.projectId, facts, read.incarnationId, caller), caller }, read.copyLevels);
            const answer: EdgeAdmitAnswer = {
                ...callerOf(credential.subject, credential.family?.clientId ?? null, read.hostApp),
                ticket: mintTicket(ticketKey, {
                    v: 1, sub: credential.subject, cred: credential.sessionId, aud: credential.audience, ws: scope.projectId, inc: read.incarnationId,
                    sp: scope.clusterId, op: 'ingest', idk: read.operationKey, exp, lo: read.logoutOrder, em: read.erasureMark, rg: read.registryGeneration, rt,
                    hc: credential.family === null ? null : hostDigestOf(hostRoot, scope.projectId, credential.family.clientId),
                    ad: administersProject(facts, 'subject'), rd: body.replaces ?? null, rs: replacedIn, cp: body.copies ?? null,
                }),
                ticketExpiresAt: exp,
                currentEpoch: decision.currentEpoch,
                roots: read.roots,
                epochKeys: read.epochKeys,
                knownIdentities: read.known,
                vetoes: read.vetoes,
                registryGeneration: read.registryGeneration,
                profile: read.maskingProfile,
                // The wire's job: what the edge compares a retry with and answers, the write's document and version among it, and whether it bound
                // the memory it names as replaced, as the first 202's.
                job: read.job === null ? null : {
                    jobId: read.job.jobId, requestFingerprint: read.job.requestFingerprint, state: read.job.state, ...documentNamed(read.job.documentId, read.job.version),
                    ...(read.job.replacement === null ? {} : { replacement: read.job.replacement }),
                },
                // The document's session, the mark this admission read: its page's masking names both.
                ...(read.documentSession === null ? {} : {
                    session: { id: read.documentSession.id, erasureMark: read.erasureMark, ...(read.documentSession.last ? { last: true as const } : {}) },
                }),
                // The tags the payload copies, each holder whose Space the request's gate admits its subject to and whose row the kernel
                // decides it reads in clear: what the edge's masking makes their values by.
                ...(copied === undefined ? {} : { copied }),
            };
            // A key that names a job: the line names it and its write's document and version, as a repeated sealed request's does, since the
            // masker answers the retry from this admission alone. No `repeated`: the masker, not the core, compares the request's fingerprint.
            const line = read.job === null ? {} : { outcome: { jobId: read.job.jobId, ...documentLine(read.job.documentId, read.job.version) } };
            return { status: 200, body: answer, ...line };
        },
    });

    const internalEdgeGetJob: Handler = Object.freeze({
        bodyLimitBytes: EDGE_CALL_BODY_LIMIT_BYTES,
        bodyStructure: EDGE_CALL_STRUCTURE,
        refuseUnread: (_headers, peer) => notTheMasker(peer),
        async handle({ body, peer, signal }): Promise<RouteAnswer> {
            const stranger = notTheMasker(peer);
            if (stranger !== null) return stranger;
            if (!isEdgeJobRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const tokenHash = presentedDigest(body.credentialDigest);
            if (tokenHash === null) return invalidRequest([{ path: '/credentialDigest', code: 'invalid_body' }], 'invalid_body');
            // Of the job's closed list, as the channel's reader holds them.
            const fields = body.fields ?? null;
            let read;
            try {
                read = await readEdgeJob(database.forRequest(signal), { projectId: body.projectId, jobId: body.jobId, laterStages: asksLaterStages(fields) },
                    { tokenHash, at: now(), audience: body.audience });
            } catch (error) {
                return error instanceof IngestJobReadFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.credential === null) return noCredential(read.bound);
            if (read.job === null) return refused('job_not_found');
            const { job, credential } = read;
            const waiting = job.state === 'queued' || job.state === 'running';
            const answer: EdgeJobAnswer = {
                job: jobAnswer(job, fields), ...(waiting ? { retryAfterSeconds: JOB_RETRY_AFTER_SECONDS } : {}), ...callerOf(credential.subject, credential.clientId, read.hostApp),
            };
            return { status: 200, body: answer, outcome: { jobId: job.jobId, state: job.state } };
        },
    });

    const internalEdgeCredential: Handler = Object.freeze({
        bodyLimitBytes: EDGE_CALL_BODY_LIMIT_BYTES,
        bodyStructure: EDGE_CALL_STRUCTURE,
        refuseUnread: (_headers, peer) => notTheMasker(peer),
        async handle({ body, peer, signal }): Promise<RouteAnswer> {
            const stranger = notTheMasker(peer);
            if (stranger !== null) return stranger;
            if (!isEdgeCredentialRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const tokenHash = presentedDigest(body.credentialDigest);
            if (tokenHash === null) return invalidRequest([{ path: '/credentialDigest', code: 'invalid_body' }], 'invalid_body');
            let read;
            try {
                read = await readEdgeCredential(database.forRequest(signal), { tokenHash, at: now(), audience: body.audience });
            } catch (error) {
                return error instanceof EdgeCredentialReadFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.credential === null) return noCredential(read.bound);
            const answer: EdgeCredentialAnswer = callerOf(read.credential.subject, read.credential.clientId, read.hostApp);
            return { status: 200, body: answer, outcome: {} };
        },
    });

    const internalEdgeListSpaces: Handler = Object.freeze({
        bodyLimitBytes: EDGE_CALL_BODY_LIMIT_BYTES,
        bodyStructure: EDGE_CALL_STRUCTURE,
        refuseUnread: (_headers, peer) => notTheMasker(peer),
        async handle({ body, peer, signal }): Promise<RouteAnswer> {
            const stranger = notTheMasker(peer);
            if (stranger !== null) return stranger;
            if (!isEdgeSpacesRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const tokenHash = presentedDigest(body.credentialDigest);
            if (tokenHash === null) return invalidRequest([{ path: '/credentialDigest', code: 'invalid_body' }], 'invalid_body');
            let read;
            try {
                read = await readEdgeSpaces(database.forRequest(signal), { projectId: body.projectId }, { tokenHash, at: now(), audience: body.audience });
            } catch (error) {
                return error instanceof SpaceReadFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.credential === null) return noCredential(read.bound);
            const listed = readableAnswer(read.facts, read.spaces, { kind: 'subject', subject: read.credential.subject }, read.released);
            if (listed.status !== 200) return listed;
            return { ...listed, body: { ...(listed.body as object), ...callerOf(read.credential.subject, read.credential.clientId, read.hostApp) } };
        },
    });

    return Object.freeze({ internalEdgeAdmit, internalEdgeGetJob, internalEdgeCredential, internalEdgeListSpaces });
}
