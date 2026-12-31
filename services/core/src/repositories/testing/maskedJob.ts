// The registry's part of a job, as the masker would have sealed it, for the suites: what a queue's or a commit's suite needs to
// stand on the delivered statements (services/core/src/repositories/maskedIngest.ts), with no masker. Its ciphertexts are of a gbc/1
// blob's shape and open nowhere: the core reads their length and their header's epoch, and nothing else. Its identities come off the
// request's anchors, as the masker's proposals would; its commitment is an id's digest, the id its first 8 bytes. And the worker's
// channel to the masker as the suites stand it in: no reseal, a reseal of the suite's, and a derived masking that hands back what a
// version's later stages sent it (the ingest by document).

import { createHash, randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Sql } from 'postgres';
import type { Database, Executor } from '../../../../../packages/db/src/index.ts';
import type { DerivedMaskAnswer, DerivedMaskRequest, EpochResealAnswer, EpochResealRequest } from '../../../../../packages/masker-wire/src/index.ts';
import type { DelegatedNamespace } from '../../../../../packages/kernel-authorization/src/index.ts';
import { VALUE_BLOB_BYTES, proposedTypes, stageJobOf, type SealedMaterial } from '../../ingest/contract.ts';
import type { ApiKeyProof } from '../../keys/apiKeys.ts';
import { ingestJobs } from '../../schema/index.ts';
import type { EnqueuedIngestJob } from '../ingestJobs.ts';
import { enqueueMaskedIngest, type MaskedActor } from '../maskedIngest.ts';
import { writingOf } from '../../http/ingestWrite.ts';

/** The class of a type (services/masker/src/entities.ts, classOf: a suite may not reach the masker from the core's tree). */
const classOf = (type: string): SealedMaterial['identities'][number]['class'] => (['PERSON', 'ORGANIZATION', 'LOCATION'].includes(type) ? 'name'
    : type.toLowerCase() as 'email' | 'phone' | 'identifier' | 'domain');

/** A commitment whose first 8 bytes are the id. */
export const commitmentOf = (id: string): string => id + createHash('sha256').update(id).digest('hex').slice(16);

/**
 * A blob of a gbc/1 shape under `epoch`, which opens nowhere: its version, its epoch, `bytes` in all -- a registry value's width unless a
 * suite says, which a dictionary's piece may take as well (contract.ts, VALUE_BLOB_BYTES).
 */
export function blobUnder(epoch: number, fill = 0xab, bytes = VALUE_BLOB_BYTES): Uint8Array {
    const blob = new Uint8Array(bytes).fill(fill);
    blob[0] = 1;
    new DataView(blob.buffer).setUint32(1, epoch);
    return blob;
}

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

/** A namespace of a write: 64 random bits. */
export const namespaceOf = (): string => randomBytes(8).toString('hex');

/** What the masker would have sealed for a request of these anchors, each identity with a value, the dictionary one piece. */
export function sealedFor(anchors: readonly string[], patch: Partial<SealedMaterial> = {}): SealedMaterial {
    const epoch = patch.epoch ?? 0;
    const identities = [...proposedTypes(anchors)].map(([id, type]) => ({ id, class: classOf(type), type: type as SealedMaterial['identities'][number]['type'], commitment: commitmentOf(id) }));
    return {
        identities, namespace: namespaceOf(), dictionary: [b64(blobUnder(epoch))], values: identities.map(({ id }) => ({ id, blob: b64(blobUnder(epoch)) })), epoch,
        maskedBy: '{"schema":"gbtag/1","suite":true}', fingerprint: 'f'.repeat(64), redactedLarge: 0, ...patch,
    };
}

/** A body's anchors, whatever else it holds. */
function anchorsOfBody(request: Readonly<Record<string, unknown>>): readonly string[] {
    const source = request.source as { readonly entityAnchors?: unknown } | undefined;
    const list = source?.entityAnchors;
    return Array.isArray(list) ? list.filter((anchor): anchor is string => typeof anchor === 'string') : [];
}

type NewJob = {
    readonly jobId: string;
    readonly projectId: string;
    readonly clusterId: string;
    readonly memoryId: string;
    readonly projectIncarnationId: string;
    /** The masked request the job holds. */
    readonly request: Readonly<Record<string, unknown>>;
    readonly idempotencyKeyDigest: string;
    readonly requestFingerprint: string;
    /** What differs from sealedFor's. */
    readonly sealed?: Partial<SealedMaterial>;
    /** The project's erasure mark the route read before the masking: 0, no erasure seen, unless a suite says. */
    readonly erasureMark?: number;
    /** The receipt's ticket its door took: the next one the sequence gives, unless a suite says (receiptTicketOf). */
    readonly receiptTicket?: number;
};

/** The next receipt's ticket, as a door's first statement takes it (core.receipt_tickets): a suite's writes in their order are received in it. */
export async function receiptTicketOf(db: Executor): Promise<number> {
    const rows = await db.execute(sql`SELECT pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass)::text AS ticket`) as unknown as ReadonlyArray<{ ticket: string }>;
    return Number(rows[0]!.ticket);
}

/** A session's job, as the queue's suites enqueue one. */
export type NewIngestJob = NewJob & { readonly subject: string };

/** A key's job. */
export type NewKeyIngestJob = NewJob & { readonly appId: string; readonly owner: DelegatedNamespace };

async function enqueued(db: Executor, job: NewJob, actor: MaskedActor, at: Date): Promise<EnqueuedIngestJob | null> {
    const epochOfRequest = (job.request.source as { readonly epoch?: unknown } | undefined)?.epoch;
    const sealed = sealedFor(anchorsOfBody(job.request), { fingerprint: job.requestFingerprint, ...(typeof epochOfRequest === 'number' ? { epoch: epochOfRequest } : {}), ...job.sealed });
    const answer = await enqueueMaskedIngest(db, { ...job, actor, sealed, at, erasureMark: job.erasureMark ?? 0, registryGeneration: 0, receiptTicket: job.receiptTicket ?? await receiptTicketOf(db), writing: writingOf(actor, null, {})! });
    if (answer.ok) return answer.named;
    if (answer.refusal === 'no_live_key') return null;
    throw Object.assign(new Error(`the job's statement refused: ${answer.refusal}`), { refusal: answer });
}

/** A session's job enqueued on the delivered statement; its statement's refusal thrown. */
export async function enqueueIngestJob(db: Executor, job: NewIngestJob, at: Date): Promise<EnqueuedIngestJob> {
    return enqueued(db, job, { kind: 'subject', subject: job.subject }, at) as Promise<EnqueuedIngestJob>;
}

/** A key's job enqueued on the delivered statement, off the key's row: null when the key does not hold. */
export function enqueueIngestJobUnderApiKey(db: Executor, job: NewKeyIngestJob, proof: ApiKeyProof, at: Date): Promise<EnqueuedIngestJob | null> {
    return enqueued(db, job, { kind: 'api_key', proof, appId: job.appId, owner: job.owner }, at);
}

/**
 * The id of the first stage's job of the version a write's page was received into (contract.ts, stageJobOf, as the route's statement
 * derives it): the job a worker claims for a write, the page's own being held for its version's stages (the ingest by document).
 * A write of no source is a version of its memory's document of one page, complete at once, its first stage enqueued beside it.
 */
export async function firstStageOf(db: Executor, pageJobId: string): Promise<string> {
    const [row] = await db.select({ documentId: ingestJobs.documentId, version: ingestJobs.documentVersion }).from(ingestJobs).where(eq(ingestJobs.jobId, pageJobId));
    if (row === undefined || row.documentId === null || row.version === null) throw new Error(`no page's job ${pageJobId} names a version`);
    return stageJobOf(row.documentId, row.version, 1).jobId;
}

/**
 * A page's write received at `at` on the server's clock too, by which the pace of a document's pages is read (documentStages.ts, briefWaiting): its version's first
 * stage enqueued at that instant, in the transaction that shows it to a worker.
 */
export function receiveIngestJobAt(db: Database, job: NewIngestJob, at: Date): Promise<void> {
    return db.transaction(async (tx) => {
        await enqueueIngestJob(tx, job, at);
        await tx.update(ingestJobs).set({ enqueuedAt: at }).where(eq(ingestJobs.jobId, await firstStageOf(tx, job.jobId)));
    });
}

/** The places a suite's masker declares, past any worker's: its turns are full only where a lesson says so (masker-wire, PLACES_HEADER). */
export const UNBOUNDED_PLACES = Object.freeze({ places: (): number | null => Number.POSITIVE_INFINITY });

/** The derived masking of a worker whose suite answers none: a stage that asks for one is the suite's failure. */
export const NO_DERIVED_MASK = Object.freeze({ derivedMask: async (): Promise<never> => { throw new Error('a derived masking the suite answers none of'); }, ...UNBOUNDED_PLACES });

/** The channel of a worker whose suite meets no rotation and answers no derived masking: a reseal asked for is the suite's failure. */
export const NO_RESEAL = Object.freeze({ epochReseal: async (): Promise<never> => { throw new Error('a reseal no rotation asked for'); }, ...NO_DERIVED_MASK });

/**
 * The derived masking of a worker whose suite runs a version's later stages (services/core/src/ingest/document/derivedWrite.ts): every
 * text handed back as it was sent, for the suites' model doubles name no one the masker would mask; an identifier holding nothing; and
 * the write a dictionary of one piece under the Space's current epoch the call names, no identity, no Tier 3 tag; each call kept.
 */
export function derivedMaskAsSent(): { readonly calls: DerivedMaskRequest[]; derivedMask(request: DerivedMaskRequest): Promise<DerivedMaskAnswer>; places(): number | null } {
    const calls: DerivedMaskRequest[] = [];
    return {
        ...UNBOUNDED_PLACES,
        calls,
        async derivedMask(request) {
            calls.push(request);
            return {
                derived: request.derived.map((text) => ({ ...('text' in text ? { masked: text.text } : { identifiers: text.identifiers.map(() => ({ holdsMasked: false, holdsClear: false })) }),
                    erasureKeys: [], pieceKeys: [], vocabulary: { entries: [], ids: [] }, keptEntries: [] })),
                namespace: namespaceOf(), anchors: [], identities: [], tier3Tags: [], dictionary: [b64(blobUnder(request.currentEpoch))], values: [],
                epoch: request.currentEpoch, maskedBy: '{"schema":"gbtag/1","suite":true,"derived":true}',
                provenance: { call: request.call, sources: request.source.writes.map((write) => ({ memoryId: write.memoryId, namespace: write.namespace })) },
                redactedLarge: 0,
            };
        },
    };
}

/**
 * The channel of a worker whose suite runs a version's three stages and meets no rotation: its derived maskings answered as they were sent
 * (derivedMaskAsSent), a reseal asked for the suite's failure.
 */
export function stagesMasker(): { readonly epochReseal: typeof NO_RESEAL.epochReseal } & ReturnType<typeof derivedMaskAsSent> {
    return { epochReseal: NO_RESEAL.epochReseal, ...derivedMaskAsSent() };
}

/**
 * The channel of a worker that meets a rotation: every blob of a call under the epoch the call names as current, as long as the one it
 * stands for, as the masker's reseal keeps each content; each call kept.
 */
export function resealingMasker(): { readonly calls: EpochResealRequest[]; epochReseal(request: EpochResealRequest): Promise<EpochResealAnswer> } & typeof NO_DERIVED_MASK {
    const calls: EpochResealRequest[] = [];
    return {
        ...NO_DERIVED_MASK,
        calls,
        async epochReseal(request) {
            calls.push(request);
            const under = (blob: string) => b64(blobUnder(request.currentEpoch, 0xcd, Buffer.from(blob, 'base64url').length));
            return { epoch: request.currentEpoch, dictionary: request.dictionary.map(under), values: request.values.map(({ id, blob }) => ({ id, blob: under(blob) })) };
        },
    };
}

const wrapOf = (seed: number): Buffer => Buffer.alloc(60, seed);

/**
 * A Space rotated by hand on the real tables, its wraps of this suite's bytes: the epoch key of `from` kept as a retired wrap, purpose 4,
 * a new one's wrap at `to`, and clusters.current_epoch moved.
 */
export async function rotatedByHand(sql: Sql, projectId: string, clusterId: string, from: number, to: number): Promise<void> {
    const wrap = (purpose: number, counter: number) => ({ project_id: projectId, purpose, cluster_id: clusterId, scope: clusterId, counter, key_id: 'A'.repeat(43), ciphertext: wrapOf(counter + 1) });
    await sql`INSERT INTO core.enclave_wraps ${sql(wrap(4, from))} ON CONFLICT (project_id, scope, counter, key_id) DO UPDATE SET purpose = 4`;
    await sql`INSERT INTO core.enclave_wraps ${sql(wrap(2, to))}`;
    await sql`UPDATE core.clusters SET current_epoch = ${to} WHERE project_id = ${projectId} AND cluster_id = ${clusterId}`;
}
