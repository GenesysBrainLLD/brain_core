// An ingest's write at the binding's one door (enqueueAdmitted), the second statement of every route that writes: the job with its
// claim, in one statement (services/core/src/repositories/maskedIngest.ts). The sealed route reads its first statement with what it
// must carry beside the facts, under a session or a key (sealedIngestRoute.ts); POST /v1/ingest (ingestRoute.ts) reads none here, its
// first statement the edge's admission (edgeRoutes.ts), its subject and incarnation the admission's ticket's.
//
// The operation is the request's Idempotency-Key, scoped to the actor, and F is the masker's (ingestOperation.ts). A chat's turn writes
// its thread at the same door (writeTurnAdmitted), its turn's id held to the client's form and its speaker as its credential declares it,
// and each fact its answer remembered as the masked ingest receives a memory, in the turn's one statement.

import { createHash } from 'node:crypto';
import type { DelegatedNamespace, MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { CLIENT_MEMORY_ID, pageListText, type Replaces, type Speaker } from '../../../../packages/masker-wire/src/index.ts';
import { spacePublicationFor, type IngestionRequest, type IngestRejection, type SealedMaterial } from '../ingest/contract.ts';
import type { SpaceScope } from '../ingest/ports.ts';
import type { EnqueuedIngestJob } from '../repositories/ingestJobs.ts';
import { enqueueMaskedIngest, MaskedEnqueueFailure, writeTurn, type MaskedActor, type MaskedEnqueue, type TurnWrite, type TurnWritten, type WritingMember } from '../repositories/maskedIngest.ts';
import type { ReplacementRefusal } from '../repositories/maskedIngest.ts';

export type IngestWriteInput = {
    readonly scope: SpaceScope;
    readonly request: IngestionRequest;
    /** The masked request as the contract parsed it, as it came: what the job holds while it waits or runs. */
    readonly body: Readonly<Record<string, unknown>>;
    /** What the masker sealed for the family, its proposals and F among it. */
    readonly sealed: SealedMaterial;
    /** The SHA-256 of the request's Idempotency-Key, which names the operation: the sealed route's digest of its header, the edge's ticket's. */
    readonly idempotencyKeyDigest: string;
    readonly jobId: string;
    /** The job's arrival, on the writer's clock. */
    readonly at: Date;
    /**
     * The project's erasure mark the write's path read before it was masked: a column of the route's first statement, the sealed route's
     * (sealedIngestFacts.ts) or the edge's admission's, carried in its ticket (edgeAdmission.ts). What the page's held job names (maskedIngest.ts).
     */
    readonly erasureMark: number;
    /** The registry's generation the write's path read with the vetoes it was masked with, carried as the mark is: what the page's held job names. */
    readonly registryGeneration: number;
    /** The receipt's ticket the write's door took in its first statement, before its masking (maskedIngest.ts). */
    readonly receiptTicket: number;
    /** The MCP host that writes for its person, by its digest keyed by the project, as the edge admitted it (admissionTicket.ts, hostDigestOf); null at every other door. */
    readonly host: string | null;
    /**
     * The writer's reader, its read rule's, as the route's first statement read its credential: what a memory the write replaces is read
     * under, in the Spaces its request gate admitted (`replacedIn`), none for a writer that may read none.
     */
    readonly reader: MemoryReader;
    /** Whether its writer held the project's mandate on the facts the route's first statement read (administersProject): what its job keeps. */
    readonly administered: boolean;
    /** The Spaces the writer's request gate admits a memory the write replaces in (readerView.ts, replacedSpaces): none where it names none. */
    readonly replacedIn: readonly string[];
    /** Whether the page's sender said that others of its document come after it (packages/masker-wire, PAGES_FOLLOW_HEADER): the sealed route's alone. */
    readonly pagesFollow?: boolean;
};

/**
 * Why a write was not enqueued: before any statement, a memory id of the reserved form, which no write binds (400 memory_id_reserved), or a
 * publication to the Space no publication the read rule reads can name (400 invalid_request); then each refusal of its statement, as
 * maskedIngest.ts's MaskedEnqueued says them, an epoch of the ciphertexts that is not the Space's as the write gate's (`refused`).
 */
export type IngestWriteRefusal =
    | { readonly reason: 'no_live_key' | 'no_live_session' | 'begun_before_kill' | 'entity_collision' | 'tier3_namespace_taken' | 'no_space' | 'memory_id_taken' | 'memory_id_reserved'
        | 'publication_unrepresentable' | 'speaker_undeclarable' | 'document_deleted' | ReplacementRefusal }
    | { readonly reason: 'version_open'; readonly openVersion: string }
    | { readonly reason: 'writing_mismatch'; readonly member: WritingMember }
    | { readonly reason: 'idempotency_key_reused'; readonly jobId: string }
    | { readonly reason: 'refused'; readonly rejection: IngestRejection };

export type IngestWrite =
    | { readonly ok: true; readonly named: EnqueuedIngestJob }
    | { readonly ok: false; readonly refusal: IngestWriteRefusal };

const refuse = (reason: Exclude<IngestWriteRefusal['reason'], 'refused' | 'version_open' | 'writing_mismatch' | 'idempotency_key_reused'>): IngestWrite => ({ ok: false, refusal: { reason } as IngestWriteRefusal });

/**
 * Who a write says spoke and what it is, as its credential may declare them, the door's default where it says none: a key alone its app's agent, never
 * a person; a key naming an end user, a member's session and the REST edge a person, or her agent; an MCP host's write its person's agent's statement
 * unless it says otherwise (MCP_WRITING). A text is a document, a typed write said, dated by its receipt, unless either says otherwise; its zone as given.
 */
export function writingOf(actor: MaskedActor, host: string | null, request: Pick<IngestionRequest, 'speaker' | 'source' | 'zone' | 'typed'>): MaskedEnqueue['writing'] | null {
    const keyAlone = actor.kind === 'api_key' && actor.owner.kind === 'app';
    if (keyAlone && request.speaker === 'person') return null;
    const speaker = request.speaker ?? (keyAlone ? 'agent' : 'person');
    return { speaker, source: request.source ?? (request.typed === undefined ? 'document' : 'said'), host, ...(request.zone === undefined ? {} : { zone: request.zone }) };
}

/**
 * What a key's operation compares: F names a request and not the namespace it writes in, and a key's operation asked for another end
 * user is another request, the same key's refusal (422), never the first end user's job. A subject's namespace is its operation's.
 */
export function fingerprintUnder(fingerprint: string, owner: DelegatedNamespace): string {
    return createHash('sha256').update(JSON.stringify([fingerprint, owner.kind, owner.id])).digest('hex');
}

/**
 * A page as the second statement receives it into its document (services/core/src/repositories/maskedIngest.ts): its document and its
 * number, its version's id and list when it is of a version, and when sent alone the version it closes and whether others follow it: a
 * version sent whole has one brief by its own list. Null for a write of no page, and for a connector item's, received into its item's
 * document with a page it names beside it.
 */
function pageOf(request: IngestionRequest, pagesFollow: boolean): MaskedEnqueue['page'] {
    const { page, connector } = request.provenance;
    if (page === null || connector !== null) return null;
    return {
        sourceDoc: page.sourceDoc, pageNumber: page.pageNumber,
        version: page.version === undefined ? null : { id: page.version.id, pages: pageListText(page.version.pages) },
        closes: page.closes ?? null,
        follows: pagesFollow && page.version === undefined,
    };
}

/** A connector item's write as the second statement receives it, into its item's document of one page; null for any other. */
function itemOf(request: IngestionRequest): MaskedEnqueue['item'] {
    const { connector } = request.provenance;
    return connector === null ? null : { source: connector.source, externalId: connector.externalId };
}

/** The second statement of a write admitted, and what it came to as the route reads it. The one door of every route's binding, so the memory id's form
 * is held here whatever reader the route read its body with: the reserved form, the core's own (packages/masker-wire, CLIENT_MEMORY_ID), is no
 * write's, refused before anything binds it; both routes refuse it first, in their reader (ingestBody.ts). So is a publication to the Space: the
 * commit stamps the family's rows with the one spacePublicationFor builds, and a writer it builds none for -- an app's end user, whose namespace's id
 * holds a '/' the read rule's ids refuse -- is refused here before any statement, rather than given a family the commit could not publish. */
export async function enqueueAdmitted(db: Executor, actor: MaskedActor, input: IngestWriteInput & { readonly projectIncarnationId: string }): Promise<IngestWrite> {
    const { scope, sealed, request } = input;
    if (!CLIENT_MEMORY_ID.test(request.memoryId)) return refuse('memory_id_reserved');
    const owner = actor.kind === 'subject' ? { kind: 'subject' as const, id: actor.subject } : actor.owner;
    if (request.publishToSpace === true && spacePublicationFor(scope, owner, request.memoryId) === null) return refuse('publication_unrepresentable');
    const writing = writingOf(actor, input.host, request);
    if (writing === null) return refuse('speaker_undeclarable');
    const enqueued = await enqueueMaskedIngest(db, {
        jobId: input.jobId, projectId: scope.projectId, clusterId: scope.clusterId, memoryId: request.memoryId, actor,
        idempotencyKeyDigest: input.idempotencyKeyDigest, projectIncarnationId: input.projectIncarnationId, request: input.body, sealed, at: input.at,
        page: pageOf(request, input.pagesFollow === true), item: itemOf(request), erasureMark: input.erasureMark, registryGeneration: input.registryGeneration, receiptTicket: input.receiptTicket,
        writing, replaces: request.replaces ?? null, reader: input.reader, administered: input.administered, replacedIn: input.replacedIn,
    });
    if (enqueued.ok) return { ok: true, named: enqueued.named };
    if (enqueued.refusal === 'stale_epoch') return { ok: false, refusal: { reason: 'refused', rejection: { reason: 'stale_epoch', currentEpoch: enqueued.currentEpoch } } };
    if (enqueued.refusal === 'version_open') return { ok: false, refusal: { reason: 'version_open', openVersion: enqueued.openVersion } };
    if (enqueued.refusal === 'writing_mismatch') return { ok: false, refusal: { reason: 'writing_mismatch', member: enqueued.member } };
    if (enqueued.refusal === 'idempotency_key_reused') return { ok: false, refusal: { reason: 'idempotency_key_reused', jobId: enqueued.jobId } };
    return refuse(enqueued.refusal);
}

/**
 * A fact a turn's answer remembered, as its write is enqueued: its id of the core's reserved form, the masked ingest's body read whole;
 * whether it is published unless the thread's mark, as the turn's write holds it, keeps it to its asker; and, a fact its asker's gesture
 * writes again, published, the private fact it publishes.
 */
export type FactWrite = {
    readonly memoryId: string; readonly body: Readonly<Record<string, unknown>>; readonly sealed: SealedMaterial; readonly jobId: string;
    readonly idempotencyKeyDigest: string; readonly unlessMarked: boolean; readonly publishedFrom: string | null;
    /** Who it says spoke: its turn's speaker, a copy its source's. */
    readonly speaker: Speaker;
    /** The memory it replaces, as its model named it, at the version its turn showed it, read under the turn's reader; a copy's, its source's as bound. */
    readonly replaces: Replaces | null;
};

/**
 * A turn's write as its route asks it: its speaker as its route held it to its credential (writingOf), the turn's entry; its facts, with what
 * their jobs name -- the project's incarnation, the registry's generation, the receipt's ticket the first statement took, the arrival; and
 * its speaker's zone, its header's, which every fact it writes is written with, a gesture's copy too; none where its header names none.
 */
export type TurnWriteAsked = Omit<TurnWrite, 'facts'> & { readonly facts: readonly FactWrite[]; readonly zone?: number };

/**
 * A chat turn's write, one statement (maskedIngest.ts, writeTurn) whatever its facts, at the door every write takes, its ids' forms held where
 * they come in -- the turn's by its envelope's header, each fact's by the masker's channel; each fact as the masked ingest receives a memory,
 * its readers the thread's mark's as it holds it.
 */
export async function writeTurnAdmitted(db: Executor, input: TurnWriteAsked): Promise<TurnWritten
    | { readonly ok: false; readonly refusal: 'no_receipt_ticket' }> {
    if (input.facts.length > 0 && input.receiptTicket === null) return { ok: false, refusal: 'no_receipt_ticket' };
    const { zone, ...turn } = input;
    return writeTurn(db, {
        ...turn,
        facts: input.facts.map((fact) => ({
            jobId: fact.jobId, memoryId: fact.memoryId, idempotencyKeyDigest: fact.idempotencyKeyDigest, request: fact.body, sealed: fact.sealed,
            writing: { speaker: fact.speaker, source: 'said', host: null, ...(zone === undefined ? {} : { zone }) }, page: null, item: null, replaces: fact.replaces,
            fact: { conversationId: input.conversationId, message: input.turn.familyId, publishedFrom: fact.publishedFrom, unlessMarked: fact.unlessMarked },
        })),
    });
}

export { MaskedEnqueueFailure };
