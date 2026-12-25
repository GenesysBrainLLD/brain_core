// POST /v1/ingest, internalIngestMasked: what the masker made of a clear text -- the masked content and its anchors, the identities it
// proposes, what it sealed. Internal and the masker's alone, taken from its service identity on the authenticated channel (mTLS,
// packages/masker-wire, SERVICE_IDENTITY), so that no client can pass the clear for the masked. The masker admitted the write at the
// core first (edgeRoutes.ts, internalEdgeAdmit), and this route takes that ticket (admissionTicket.ts) in place of verifying the
// credential twice, which the write would pay in latency. All it decides from the request alone -- the channel, the scope's headers, the
// ticket, whose digest of the operation's key is the key it writes, the body -- comes before any statement (ingestRoute.test.ts);
// then ONE statement through the binding's door (ingestWrite.ts, enqueueAdmitted, its refusals IngestWriteRefusal's), two round trips
// (tools/sealed/sealedIngest.test.ts counts it with its admission), and 202 with the job; each stage's commit decides the write gate
// again (documentStages.ts, `gate`). A 57014 or a lost 202 says nothing of the job: the caller asks again with the same ticket's key and
// the same F, answered the first job while its row is kept (INGEST_JOBS_RETENTION_MS); the log line is the boundary's answer line.

import { createHash, randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { SPACE_WRITE_REFUSALS, type SpaceWriteRefusal } from '../../../../packages/kernel-authorization/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { PROJECT_READ_ONLY, SPEAKER_OF_A_KEY, WRITING_OF_A_VERSION } from '../../../../packages/surface/src/index.ts';
import type { IngestRejection } from '../ingest/contract.ts';
import { ticketNames, verifyTicket, type AdmissionTicket, type TicketKey } from './admissionTicket.ts';
import { channelRefused, internal, statementFailure, thrown, unauthorized, unavailable } from './answers.ts';
import { INGEST_BODY_LIMIT_BYTES, INGEST_BODY_STRUCTURE, readIngestBody } from './ingestBody.ts';
import type { WritingMember } from '../repositories/maskedIngest.ts';
import { enqueueAdmitted, MaskedEnqueueFailure, type IngestWrite } from './ingestWrite.ts';
import { jobLocation } from './jobRoute.ts';
import { invalidRequest, refused, type ProblemAnswer } from './problem.ts';
import { readWriteScopeHeaders } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** A job's id: 'job_' and 16 bytes of a CSPRNG in lowercase hex, which ingest_jobs_job_id_format_chk holds. */
export function mintIngestJobId(): string {
    return `job_${randomBytes(16).toString('hex')}`;
}

/** The write gate's refusals, the kernel's, each its own code at its status in the problem table. */
const WRITE_REFUSALS: ReadonlySet<string> = new Set(SPACE_WRITE_REFUSALS);
/** Where a page's declaration differs from its version's, by the member that differs first: a host, which no body names, by its document. */
const WRITING_PLACES: Readonly<Record<WritingMember, string>> = { speaker: '/speaker', source: '/source', host: '/provenance/sourceDoc' };
const isWriteRefusal = (reason: string): reason is SpaceWriteRefusal => WRITE_REFUSALS.has(reason);

/** The write gate's refusal as the route answers it: its code, and for a rekey or an epoch, the Space's epoch and state. */
export function refusedWrite(rejection: IngestRejection): ProblemAnswer {
    if (!isWriteRefusal(rejection.reason)) return internal({ refusal: rejection.reason });
    const code = rejection.reason;
    if ((rejection.reason === 'space_rekeying' || rejection.reason === 'stale_epoch') && rejection.currentEpoch !== undefined) {
        // The gate refuses a rekey before it compares the epoch, so an epoch past is refused on a Space that is active.
        const state = rejection.reason === 'space_rekeying' ? 'rekeying' : 'active';
        return refused(code, { currentEpoch: rejection.currentEpoch, state });
    }
    return refused(code, 'readOnly' in rejection && rejection.readOnly === true ? { detail: PROJECT_READ_ONLY } : {});
}

/** A write's statement that failed, as a route answers it: its code's answer, and how a statement its request's end left ended. */
export function failedWrite(error: MaskedEnqueueFailure): RouteAnswer {
    const answer = statementFailure('IngestJobFailure', error.code);
    return error.settled === null ? answer : { ...answer, outcome: { ...answer.outcome, settled: error.settled } };
}

/** A write's document and version on its line, as its stages' lines name them: 0 and overtaken where a newer version overtook it. */
export const documentLine = (documentId: string | null, version: number | null) =>
    (documentId === null ? {} : { documentId, version, ...(version === 0 ? { overtaken: true } : {}) });

/** A write's document and the version it was received into in its 202, 0 where a newer one overtook it: what a writer cites, the job living a day. */
export const documentNamed = (documentId: string | null, version: number | null): { documentId?: string; version?: number } =>
    (documentId === null || version === null ? {} : { documentId, version });

/** What a write came to, as a route answers it: the sealed route's and this one's second statement alike. */
export function answeredWrite(written: IngestWrite, projectId: string): RouteAnswer {
    if (!written.ok) {
        const { refusal } = written;
        if (refusal.reason === 'refused') return refusedWrite(refusal.rejection);
        // No id in the answer: a collision says nothing of what the registry holds.
        if (refusal.reason === 'entity_collision') return refused('entity_collision');
        // A page sent alone while a version of its document is open: nothing written, and the open version's id, the writer's own, which
        // a page sent alone names in its provenance's `closes` to close it (docs/architecture/formats/client.md).
        if (refusal.reason === 'version_open') return refused('version_open', { openVersion: refusal.openVersion });
        // A memory id another write's family holds -- another writer's, a page's or an item's, or a memory a page or an item cannot take --:
        // nothing written, and nothing named of whose it is (docs/architecture/formats/client.md, "A memory id").
        if (refusal.reason === 'memory_id_taken') return refused('memory_id_taken');
        // A memory id of the reserved form, which the binding's door refuses whatever reader the route read it with (ingestWrite.ts).
        if (refusal.reason === 'memory_id_reserved') return refused('memory_id_reserved');
        // A write admitted before its document's deletion, or a page of the version the deletion left open: nothing written, so that no
        // write in flight makes a deleted document anew; a new upload takes its ticket after the deletion (maskedIngest.ts, the fence).
        if (refusal.reason === 'document_deleted') return refused('document_deleted');
        // A memory the write names as replaced that it may not: no memory, the write's own, or not at the version it names -- which a memory
        // none holds and one its writer may not read are alike --: nothing written (maskedIngest.ts, GB017 to GB019).
        if (refusal.reason === 'replaces_not_a_memory' || refusal.reason === 'replaces_itself' || refusal.reason === 'replaces_version_moved') return refused(refusal.reason);
        // A publication asked for by a writer no publication can name, an app's end user: the client's to correct, nothing written.
        if (refusal.reason === 'publication_unrepresentable') return invalidRequest([{ path: '/publishToSpace', code: 'publication_unrepresentable' }]);
        // A key alone that declares a person speaking: nothing written, and the next step, a constant of the surface's, never the request's words.
        if (refusal.reason === 'speaker_undeclarable') return invalidRequest([{ path: '/speaker', code: 'speaker_undeclarable', message: SPEAKER_OF_A_KEY }]);
        // A page declaring otherwise than the pages of its version: nothing written, the member by its place -- a host by the document its
        // version's pages came under -- and the next step, a constant of the surface's.
        if (refusal.reason === 'writing_mismatch') return invalidRequest([{ path: WRITING_PLACES[refusal.member], code: 'writing_mismatch', message: WRITING_OF_A_VERSION }]);
        // The operation named a job already, for another request: the key used twice, which no answer reconciles. Refused inside the
        // statement, so that nothing of this request stays (maskedIngest.ts, GB007).
        if (refusal.reason === 'idempotency_key_reused') return refused('idempotency_key_reused', {}, { refusal: 'idempotency_key_reused', jobId: refusal.jobId });
        // A namespace another owner holds: nothing was written, no job took the key, and the same key masks again.
        if (refusal.reason === 'tier3_namespace_taken') return unavailable({ refusal: 'tier3_namespace_taken' });
        // The Space the gate admitted, gone since: answered as a Space not found.
        if (refusal.reason === 'no_space') return refused('space_not_found', {}, { refusal: 'space_not_found' });
        return unauthorized(refusal.reason);
    }
    const { named } = written;
    const { jobId, state, documentId, version } = named;
    const repeated = !named.enqueued;
    return {
        status: 202,
        headers: { location: jobLocation(projectId, jobId) },
        body: { status: 'Accepted', jobId, state, repeated, ...documentNamed(documentId, version), ...(named.replacement === undefined ? {} : { replacement: named.replacement }) },
        outcome: { jobId, ...(repeated ? { repeated } : {}), ...documentLine(documentId, version) },
    };
}

export type IngestRouteOptions = {
    /** The product's client: each request writes through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The core's key of the admission's tickets (admissionTicket.ts), the composition's. */
    readonly ticketKey: TicketKey;
    /** Epoch milliseconds, the job's arrival and the instant a ticket must hold at: `Date.now` unless given. */
    readonly now?: () => number;
    /** The job's id: mintIngestJobId unless a test gives its own. */
    readonly mintJobId?: () => string;
};

/** What the headers alone decide: the peer, the scope and the ticket, each a refusal before the body; or what they name. */
type Headed = { readonly ok: true; readonly scope: { readonly projectId: string; readonly clusterId: string }; readonly ticket: AdmissionTicket } | { readonly ok: false; readonly answer: RouteAnswer };

/** The ingest's masked form, internalIngestMasked. */
export function createIngestRoute(options: IngestRouteOptions): Handler {
    const { database, ticketKey } = options;
    const now = options.now ?? Date.now;
    const mintJobId = options.mintJobId ?? mintIngestJobId;
    const headed = (headers: IncomingHttpHeaders, peer: string | null): Headed => {
        if (peer !== SERVICE_IDENTITY.masker) return { ok: false, answer: channelRefused('no_service_identity') };
        const scope = readWriteScopeHeaders(headers);
        if (!scope.ok) return { ok: false, answer: invalidRequest([{ in: 'header', name: scope.header, code: scope.reason }]) };
        const text = headers[ADMISSION_TICKET_HEADER];
        if (typeof text !== 'string' || text === '') return { ok: false, answer: channelRefused('no_ticket') };
        const verified = verifyTicket(ticketKey, text, now());
        if (!verified.ok) return { ok: false, answer: channelRefused(verified.reason) };
        if (!ticketNames(verified.ticket, { projectId: scope.projectId, spaceId: scope.clusterId })) return { ok: false, answer: channelRefused('ticket_scope') };
        return { ok: true, scope: { projectId: scope.projectId, clusterId: scope.clusterId }, ticket: verified.ticket };
    };
    return Object.freeze({
        bodyLimitBytes: INGEST_BODY_LIMIT_BYTES,
        bodyStructure: INGEST_BODY_STRUCTURE,
        refuseUnread(headers, peer): RouteAnswer | null {
            const read = headed(headers, peer);
            return read.ok ? null : read.answer;
        },
        async handle({ headers, body, peer, signal, timeLeft }): Promise<RouteAnswer> {
            const read = headed(headers, peer);
            if (!read.ok) return read.answer;
            // A copy's mark is of a tag the edge's admission read the payload holds, as its ticket names them.
            const reading = readIngestBody(body, false, read.ticket.cp ?? []);
            if (!reading.ok) return reading.answer;
            const { scope, ticket } = read;
            // The memory the masked request names as replaced is the one its admission named and decided the Space of, or none of either.
            if ((reading.request.replaces?.document ?? null) !== ticket.rd) return invalidRequest([{ path: '/replaces', code: 'replaces_mismatch' }]);
            try {
                const written = await enqueueAdmitted(database.forRequest(signal, timeLeft), { kind: 'subject', subject: ticket.sub, logoutOrder: ticket.lo }, {
                    scope, request: reading.request, body: reading.job, sealed: reading.sealed, idempotencyKeyDigest: ticket.idk, jobId: mintJobId(), at: new Date(now()),
                    projectIncarnationId: ticket.inc, erasureMark: ticket.em, registryGeneration: ticket.rg, receiptTicket: ticket.rt, host: ticket.hc,
                    reader: { kind: 'subject', subject: ticket.sub }, administered: ticket.ad, replacedIn: ticket.rs === null ? [] : [ticket.rs],
                });
                return answeredWrite(written, scope.projectId);
            } catch (error) {
                if (error instanceof MaskedEnqueueFailure) return failedWrite(error);
                return thrown(error);
            }
        },
    });
}
