// The world the lessons of the stages' protocol stand on (documentStages.test.ts, documentStageMarks.test.ts, documentStageGate.test.ts;
// the protocol they prove is the one documentStages.ts's header names): a project of its own, a Space, a subject who
// writes in it and a member who reads it, a key of the project's app that may write in it, and what ends each writer; a write received
// through the route's own statement (maskedIngest.ts, enqueueMaskedIngest); a stage's job claimed and taken back by the queue's own
// statements (ingestJobs.ts); and the doubles a stage's ports take, each recording what it was asked and able to hold the stage at a
// call until the lesson lets it go: a promise, never a time. It reads and writes no store of the ingest by document, since the census of
// SQL text counts a module under testing/ (coreMemoriesInSqlText.test.ts; tools/indexer/usage.ts): the lessons read those stores
// themselves. Every value is invented.

import type { TestContext } from 'node:test';
import { heldWaitsReach } from './waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { TransactionRollbackError, sql, type SQLWrapper } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { connectDatabase, type Database, type DatabaseHandle } from '../../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../../packages/gbtag/src/index.ts';
import type { DelegatedNamespace, MemoryReader } from '../../../../../packages/kernel-authorization/src/index.ts';
import { inClientForm, type DerivedMaskAnswer, type DerivedMaskRequest, type Replaces } from '../../../../../packages/masker-wire/src/index.ts';
import type { ProjectRef } from '../../../../../packages/model-client/src/index.ts';
import type { ModelCall } from '../../model/ports.ts';
import { stageJobOf, type SealedMaterial } from '../../ingest/contract.ts';
import { BRIEF_CALLER } from '../../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../../ingest/document/schemaStep.ts';
import { runStageOne, type StageOnePorts } from '../../ingest/document/stageOne.ts';
import type { StageThreePorts } from '../../ingest/document/stageThree.ts';
import { runStageTwo } from '../../ingest/document/stageTwo.ts';
import { maskerDouble, type MaskerScript } from '../../ingest/document/testing/doubles.ts';
import { EMBEDDING_DIMENSIONS } from '../../schema/columns.ts';
import type { ApiKeyProof } from '../../keys/apiKeys.ts';
import { stagedJob, type StageJob } from '../documentStages.ts';
import { claimIngestJobsCounting, readTypeMap, recoverIngestJobStages, type ClaimedStageJob } from '../ingestJobs.ts';
import { TEST_CHANGE_OWNERS } from './changeOwners.ts';
import { enqueueMaskedIngest, type MaskedActor, type MaskedEnqueued } from '../maskedIngest.ts';
import { writingOf } from '../../http/ingestWrite.ts';
import { stepsBefore } from '../erasureInventory.ts';
import { postgresError } from '../postgresError.ts';
import { snapshotsBefore } from '../spaceLexicons.ts';
import { ERASURE_PAUSE_MS } from '../../worker/erasureRunner.ts';
import { createUpkeepRunner } from '../../worker/upkeepRunner.ts';
import { apiKeyWorld } from './apiKeyWorld.ts';
import { aheadOf } from './held.ts';
import { heldRelay, type HeldRelay, type HeldRelayOptions } from './heldRelay.ts';
import { blobUnder, receiptTicketOf, sealedFor } from './maskedJob.ts';
import { maintenanceUrl, type ScratchDatabase } from './scratchDatabase.ts';
import { searchWorld } from './searchWorld.ts';

/** The writer's clock, and the lease a claim mints, ended by LATER: the instant a recovery takes a lease back at. */
export const AT = new Date(Date.UTC(2026, 10, 16, 12, 0, 0));
export const LEASE = new Date(AT.getTime() + 3_600_000);
export const LATER = new Date(AT.getTime() + 7_200_000);
export const now = (): Date => AT;

/** A lesson that waits on the server fails, rather than hangs, when the wait never ends. */
export const WAITS = { timeout: 60_000 };

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** A project of its own, its Space, the subject who writes in it -- a member, as the write gate asks -- and another member, who reads. */
export type StageWorld = {
    readonly projectId: string;
    readonly clusterId: string;
    readonly owner: string;
    readonly writer: string;
    readonly member: string;
    readonly incarnation: string;
    readonly project: ProjectRef;
};

let worlds = 0;

/**
 * A world, its rows written as a suite writes them (searchWorld.ts). The queue's pending jobs of the lessons before it are deleted
 * first, so that the claim a lesson makes is answered by its own jobs alone: each lesson's attempts have ended by then.
 */
export async function stageWorld(s: ScratchDatabase): Promise<StageWorld> {
    const n = ++worlds;
    const projectId = `prj_${hex(12)}`;
    const [owner, writer, member] = [`TEST-owner-${n}`, `TEST-writer-${n}`, `TEST-member-${n}`].map((name) => `${name}-${projectId}`) as [string, string, string];
    await s.sql`DELETE FROM core.ingest_jobs WHERE state IN ('queued', 'running')`;
    const rows = searchWorld(s);
    await rows.project(projectId, owner);
    await rows.space(projectId, 'default');
    await rows.member(projectId, 'default', writer);
    await rows.member(projectId, 'default', member);
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${projectId}`;
    return { projectId, clusterId: 'default', owner, writer, member, incarnation, project: { id: projectId, incarnation } };
}

/** A key of the world's app, held by its owner, for the ingest in the world's Space: what a key's write is received with. */
export type StageKey = { readonly keyId: string; readonly appId: string; readonly proof: ApiKeyProof };

/** A key written as the issuance writes one (apiKeyWorld.ts), created before AT and holding past it, its app the project's. */
export async function stageKey(s: ScratchDatabase, w: StageWorld): Promise<StageKey> {
    const keys = apiKeyWorld(s);
    const appId = await keys.app(w.projectId);
    const key = await keys.key({ projectId: w.projectId, appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'], createdAt: new Date(AT.getTime() - 1_000) });
    return { keyId: key.keyId, appId, proof: key.proof(AT.getTime()) };
}

/** A key revoked at AT, as a revocation writes it: it holds at no commit after. */
export async function keyRevoked(s: ScratchDatabase, key: StageKey): Promise<void> {
    await apiKeyWorld(s).revoke(key.keyId, AT);
}

/** The world's writer taken out of its Space, as a removal writes it (its membership's row tombstoned): a member no more. */
export async function writerRemoved(s: ScratchDatabase, w: StageWorld): Promise<void> {
    await s.sql`UPDATE core.cluster_members SET deleted_at = ${AT}, deleted_by = ${w.owner}
        WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} AND subject = ${w.writer}`;
}

/** The project's erasure mark as the route's first statement reads it before the masking, in the row its project was made with. */
export async function markOf(s: ScratchDatabase, w: StageWorld): Promise<number> {
    const [row] = await s.sql<{ mark: string }[]>`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
    return Number(row!.mark);
}

/** Whether a transaction holds the project's erasure mark against every writer of it, as an erasure does from its move of it to its end. */
export const markTaken = (s: ScratchDatabase, projectId: string): Promise<boolean> =>
    s.sql`SELECT 1 FROM core.erasure_marks WHERE project_id = ${projectId} FOR SHARE NOWAIT`.then(() => false, () => true);

/**
 * The suite's client, a type of the project's catalog written again between what an erasure reads ahead and each of its transactions: the one text
 * the masker is asked there, the mark moved, her documents and the catalog locked, her rows not read yet (storeErasure.ts, catalogLocked).
 */
export const catalogChanged = (s: ScratchDatabase, projectId: string): Database => aheadOf(s.db, 2, async () => {
    await s.sql`UPDATE core.record_types SET description = description || ' Again.' WHERE project_id = ${projectId} AND type_name = 'event'`;
}, true);

/**
 * A write as the route receives it: a memory's (a document of one page, each write under its id the next version) or a page of a PDF's
 * version sent whole or alone (a version of its own, closing the one it names, `closes`); its anchors the tags its text names; published
 * when asked; naming the mark given or the project's now; the world's writer's, or the key's given, in its app's namespace or the one given.
 */
export type StageWrite = {
    readonly content: string;
    /** The categories its masking left in clear, as its write's stamp names them under a profile of version 1; none named, its stamp names none. */
    readonly maskedOff?: readonly string[];
    readonly memoryId?: string;
    readonly page?: { readonly sourceDoc: string; readonly number: number; readonly version?: string; readonly pages?: string; readonly closes?: string };
    /** A connector's item, the document of one page its source and its external id key (contract.ts, itemDocumentId), none unless given. */
    readonly item?: { readonly source: string; readonly externalId: string };
    readonly mark?: number;
    readonly publish?: boolean;
    readonly key?: StageKey;
    readonly owner?: DelegatedNamespace;
    /** The receipt's ticket its door took: the sequence's next, unless a suite says -- a write received before another it is admitted after. */
    readonly ticket?: number;
    /** The registry's generation the page names, read before its masking: 0 where none is given. */
    readonly generation?: number;
    /** The keys of a person's name's words its identity's claim proposes (mw1_), by the identity's id: none unless given. */
    readonly identityWords?: Readonly<Record<string, readonly string[]>>;
    /** The ids of its names that no context gave a type, proposed as read in part: none unless given. */
    readonly inPart?: readonly string[];
    /** Its arrival, AT unless given: what a held page's horizon counts from. */
    readonly at?: Date;
    /** The masker's lookup pairs of its partial names, each by its identity's id, as the masked request carries them. */
    readonly lookup?: ReadonlyArray<{ readonly key: string; readonly id: string; readonly component: 'first' | 'surname' }>;
    /** The writings of its URLs, each with the identity it stands in place of, as the masked request carries them. */
    readonly urlWritings?: ReadonlyArray<{ readonly writing: string; readonly inPlaceOf: string }>;
    /** Its write's namespace, a random one unless given: what the content's Tier 3 tags name. */
    readonly namespace?: string;
    /** The masker's keys of its names left in clear and its Tier 3 marks, as the masked request carries them, each where given. */
    readonly erasureKeys?: readonly string[];
    readonly pieceKeys?: readonly string[];
    readonly tier3Tags?: ReadonlyArray<{ readonly tag: string; readonly personal: boolean; readonly copies?: string }>;
    /** The entries of its vocabulary, and apart those of its long words, as the masked request carries them, where given. */
    readonly vocabulary?: readonly string[];
    readonly uncounted?: readonly string[];
    /** What the write is, as its request says: unless given, a document, said where it is typed; said, a statement its speaker makes. */
    readonly source?: 'document' | 'said';
    /** Its speaker's zone, minutes east of UTC, as its door read it: none unless given. */
    readonly zone?: number;
    /** The memory it replaces, as its request names it, read in the statement under its writer's reader. */
    readonly replaces?: Replaces;
    /** The Spaces its writer's request gate admitted that memory in, as a door decides them: the write's own Space unless given. */
    readonly replacedIn?: readonly string[];
    /** Who the write reads as: the world's writer, a subject, unless given; a key's reader, its cones, a lesson's to give. */
    readonly reader?: MemoryReader;
    /** The digest of its operation's key, a random one unless given: a request asked again names the first's. */
    readonly keyDigest?: string;
    /** The subject that writes it, the world's writer unless given; a key's write names none. */
    readonly subject?: string;
    /** Whether its writer held the project's mandate as its first statement read the facts: none unless given. */
    readonly administered?: boolean;
    /** A typed write's records as the masker answered them, its content the text they render (packages/masker-wire, renderRecords): none unless given. */
    readonly typed?: {
        readonly type: { readonly id: string; readonly version: number }; readonly records: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly at: readonly number[];
        /** Each record's digest, the masker's: a stand-in of its grammar unless given, which no lesson here proves a source by. */
        readonly macs?: readonly string[];
    };
};

/**
 * A turn a lesson plants: its masked text, the answer it was given, none for a turn of rows; who sent it, its conversation's creator unless given; and what
 * else its row holds, and its answer's: the sources an answer rests on among them.
 */
export type PlantedTurn = {
    readonly text: string; readonly answer?: string; readonly by?: string; readonly familyId?: string; readonly row?: Readonly<Record<string, unknown>>;
    readonly answerRow?: Readonly<Record<string, unknown>>;
};

/** Whose a conversation a lesson plants is: a subject's, or an app's or its end user's, created under a key. */
export type ThreadOwner = { readonly kind: 'subject'; readonly id: string } | { readonly kind: 'app' | 'app_end_user'; readonly id: string; readonly key: StageKey };

/**
 * A conversation in the world's Space planted as its creation and its turns' writes leave one: each turn under a write of its own, whose dictionary
 * seals its values, its answer after it. Its id, and the namespaces of its turns' writes.
 */
export async function threadOf(s: ScratchDatabase, w: StageWorld, owner: ThreadOwner, turns: readonly PlantedTurn[]): Promise<{ readonly conversationId: string; readonly namespaces: readonly string[] }> {
    const conversationId = `conv_${hex(12)}`;
    const [actorKind, actorId] = owner.kind === 'subject' ? ['subject', owner.id] : ['api_key', owner.key.keyId];
    const at = { project_id: w.projectId, cluster_id: w.clusterId };
    const namespaces: string[] = [];
    await s.sql.begin(async (q) => {
        const count = turns.reduce((n, turn) => n + (turn.answer === undefined ? 1 : 2), 0);
        await q`INSERT INTO core.conversations ${q({ ...at, conversation_id: conversationId, actor_kind: actorKind!, actor_id: actorId!, owner_kind: owner.kind, owner_id: owner.id,
            creation_key_digest: hex(32), creation_fingerprint: hex(32), private: false, off_record: false, last_position: count })}`;
        let position = 0;
        for (const { text, answer, by, familyId = `0${hex(16).slice(1)}`, row, answerRow } of turns) {
            const ns = hex(8);
            namespaces.push(ns);
            await q`INSERT INTO core.tier3_namespaces ${q({ ...at, ns, owner_kind: 'message', memory_id: familyId, masked_by: 'TEST masker' })}`;
            await q`INSERT INTO core.family_tier3_dictionaries ${q({ ...at, ns, piece: 1, piece_count: 1, memory_id: familyId, ciphertext: blobUnder(0) })}`;
            const ofThread = { ...at, conversation_id: conversationId };
            await q`INSERT INTO core.conversation_messages ${q({ ...ofThread, position: position += 1, role: 'turn', family_id: familyId, speaker: owner.kind === 'subject' ? 'person' : 'agent',
                actor_kind: actorKind!, actor_id: by ?? actorId!, idempotency_key_digest: hex(32), request_fingerprint: hex(32), shown: q.json([]), text, tier3_ns: ns, ...row } as never)}`;
            if (answer === undefined) continue;
            await q`INSERT INTO core.conversation_messages ${q({ ...ofThread, position: position += 1, role: 'answer', family_id: `8${hex(16).slice(1)}`, text: answer, answer: q.json({ member: { text: answer } }), ...answerRow } as never)}`;
        }
    });
    return { conversationId, namespaces };
}

/** A write received: its page's job, its memory id, its document and the version it was received into. */
export type Received = { readonly jobId: string; readonly memoryId: string; readonly documentId: string; readonly version: number };

/** A write received through the route's second statement, as the route admits a masked page (maskedIngest.test.ts shows how). */
export async function receive(s: ScratchDatabase, w: StageWorld, write: StageWrite): Promise<Received> {
    const { answer, jobId, memoryId } = await admitted(s, w, write);
    assert.ok(answer.ok && answer.named.enqueued, JSON.stringify(answer));
    const [job] = await s.sql<{ document_id: string; document_version: number }[]>`SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { jobId, memoryId, documentId: job!.document_id, version: job!.document_version };
}

/** A write through the route's second statement, as `receive` sends it: the statement's answer, received or refused, its job's id and its memory id. */
/** A write's sealed material, each identity `words` names proposing those keys of its name's words, each of `inPart` proposed as read in part. */
const withWords = (sealed: SealedMaterial, words: Readonly<Record<string, readonly string[]>>, inPart: readonly string[]): SealedMaterial => ({
    ...sealed, identities: sealed.identities.map((i) => ({ ...i, ...(words[i.id] === undefined ? {} : { words: [...words[i.id]!] }), ...(inPart.includes(i.id) ? { partsOnly: true as const } : {}) })),
});

export async function admitted(s: ScratchDatabase, w: StageWorld, write: StageWrite): Promise<{ readonly answer: MaskedEnqueued; readonly jobId: string; readonly memoryId: string }> {
    const memoryId = write.memoryId ?? inClientForm(hex(16));
    const anchors = [...new Set(parseTags(write.content).filter((tag) => tag.kind === 'tier12').map((tag) => write.content.slice(tag.start, tag.end)))];
    const whole = write.page?.version === undefined ? null : { id: write.page.version, pages: write.page.pages! };
    const pageMetadata = write.page === undefined ? {}
        : { pageMetadata: { sourceDoc: write.page.sourceDoc, pageNumber: write.page.number, ...(whole === null ? {} : { pages: whole.pages, version: whole.id }),
            ...(write.page.closes === undefined ? {} : { closes: write.page.closes }), docType: 'pdf' } };
    const jobId = `job_${hex(16)}`;
    const actor: MaskedActor = write.key === undefined ? { kind: 'subject', subject: write.subject ?? w.writer }
        : { kind: 'api_key', proof: write.key.proof, appId: write.key.appId, owner: write.owner ?? { kind: 'app', id: write.key.appId } };
    const answer = await enqueueMaskedIngest(s.db, { writing: writingOf(actor, null, { ...(write.source === undefined ? {} : { source: write.source }), ...(write.zone === undefined ? {} : { zone: write.zone }),
        ...(write.typed === undefined ? {} : { typed: write.typed as never }) })!,
        jobId, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor, idempotencyKeyDigest: write.keyDigest ?? hex(32),
        projectIncarnationId: w.incarnation, at: write.at ?? AT, sealed: withWords(sealedFor(anchors, {
            ...(write.namespace === undefined ? {} : { namespace: write.namespace }),
            ...(write.maskedOff === undefined ? {} : { maskedBy: JSON.stringify({ profile: { off: write.maskedOff, version: 1 }, schema: 'gbtag/1', suite: true }) }),
        }), write.identityWords ?? {}, write.inPart ?? []),
        erasureMark: write.mark ?? await markOf(s, w), registryGeneration: write.generation ?? 0, receiptTicket: write.ticket ?? await receiptTicketOf(s.db),
        request: {
            source: { type: 'text', content: write.content, memoryId, entityAnchors: anchors, ...pageMetadata,
                ...(write.lookup === undefined ? {} : { mentionLookupV1: write.lookup.map((pair) => ({ ...pair, version: 1 })) }),
                ...(write.urlWritings === undefined ? {} : { urlWritingsV1: write.urlWritings.map((pair) => ({ ...pair })) }),
                ...(write.erasureKeys === undefined ? {} : { erasureKeys: [...write.erasureKeys] }), ...(write.pieceKeys === undefined ? {} : { pieceKeys: [...write.pieceKeys] }),
                ...(write.tier3Tags === undefined ? {} : { tier3Tags: write.tier3Tags.map(({ tag, personal, copies }) => (copies === undefined ? { tag, personal } : { tag, personal, copies })) }),
                ...(write.vocabulary === undefined ? {} : { vocabulary: [...write.vocabulary] }), ...(write.uncounted === undefined ? {} : { uncounted: [...write.uncounted] }) },
            ...(write.publish === true ? { publishToSpace: true } : {}), ...(write.replaces === undefined ? {} : { replaces: write.replaces }),
            ...(write.typed === undefined ? {} : { typed: { ...write.typed, macs: write.typed.macs ?? write.typed.records.map(() => 'm'.repeat(43)) } }),
        },
        page: write.page === undefined ? null : { sourceDoc: write.page.sourceDoc, pageNumber: write.page.number, version: whole, closes: write.page.closes ?? null },
        item: write.item ?? null,
        replaces: write.replaces ?? null, ...(write.reader === undefined && write.key !== undefined ? {} : { reader: write.reader ?? { kind: 'subject', subject: write.subject ?? w.writer } }),
        administered: write.administered ?? false, replacedIn: write.replacedIn ?? [w.clusterId],
    });
    return { answer, jobId, memoryId };
}

/** The job of a version's stage, by the ids the route and the stages derive (contract.ts, stageJobOf). */
export const stageJob = (written: Pick<Received, 'documentId' | 'version'>, stage: 1 | 2 | 3): string => stageJobOf(written.documentId, written.version, stage).jobId;

/**
 * The jobs the queue's claim takes at `at`, under a lease an hour long -- LEASE, for a claim at AT --, which must be `jobIds` and no
 * other, handed back in that order: a lesson claims the jobs it runs, and one it did not mean to run would be a stage let loose.
 */
export async function claimed(s: ScratchDatabase, jobIds: readonly string[], at: Date = AT): Promise<StageJob[]> {
    const jobs = (await claimIngestJobsCounting(s.db, at, 10, at === AT ? LEASE : new Date(at.getTime() + 3_600_000))).jobs;
    assert.deepEqual(jobs.map((job) => job.jobId).sort(), [...jobIds].sort(), 'the jobs the claim took');
    return jobIds.map((id) => stagedJob(jobs.find((job) => job.jobId === id) as ClaimedStageJob, TEST_CHANGE_OWNERS));
}

/** The queue's recovery at LATER, past every lease a claim at AT minted: the job whose lease it takes back no longer holds it. */
export async function takenBack(s: ScratchDatabase, requeued: number): Promise<void> {
    assert.deepEqual(await recoverIngestJobStages(s.db, LATER, 100), { requeued, failed: 0, firstStagesFailed: [] }, 'the leases the recovery took back');
}

// ------------------------------------------------------------------------------------------------------------- holding a port

/** A port's call held: `reached` once the stage is in it, the call going on once `release` is called, or the lesson ends. */
export type Held = { readonly reached: Promise<void>; release(): void };

/**
 * Resolves once `held` does -- the stage held where the lesson holds it, at a port's call or at the relay --, and fails at once when the
 * stage's `attempt` settles first: a stage that ends without reaching its hold is the lesson's red, never a wait to the lesson's bound.
 */
export async function reachedBy(held: Promise<void>, attempt: Promise<unknown>, where: string): Promise<void> {
    const ended = attempt.then(
        (outcome) => { throw new Error(`the stage ended before ${where}: ${JSON.stringify(outcome)}`); },
        (error: unknown) => { throw new Error(`the stage failed before ${where}: ${String(error)}`); },
    );
    ended.catch(() => {});
    await Promise.race([held, ended]);
}

/** The holds a double keeps: the next call `matches` takes is held, once. */
function holds<A>(t: TestContext | null) {
    const armed: Array<{ readonly matches: (arg: A) => boolean; readonly reached: () => void; readonly gate: Promise<void> }> = [];
    return {
        arm(matches: (arg: A) => boolean): Held {
            let reached!: () => void;
            let release!: () => void;
            const at = new Promise<void>((resolve) => { reached = resolve; });
            const gate = new Promise<void>((resolve) => { release = resolve; });
            t?.signal.addEventListener('abort', () => release(), { once: true });
            armed.push({ matches, reached, gate });
            return { reached: at, release: () => release() };
        },
        async pass(arg: A): Promise<void> {
            const index = armed.findIndex((hold) => hold.matches(arg));
            if (index < 0) return;
            const [hold] = armed.splice(index, 1);
            hold!.reached();
            await hold!.gate;
        },
    };
}

// ------------------------------------------------------------------------------------------------------------- the doubles

/** A vector of the space's width made of a text, the same for the same text: the vectors' double's answer. */
export function vectorOf(text: string): number[] {
    const digest = createHash('sha256').update(text).digest();
    return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (digest[i % digest.length]! + 1) / 256);
}

/** The vectors' port as a double: each text's vector, every text it was asked in order, and a hold of its next call. */
export function embedder(t: TestContext | null = null) {
    const asked: string[][] = [];
    const held = holds<readonly string[]>(t);
    return {
        asked,
        hold: (): Held => held.arm(() => true),
        port: async (texts: readonly string[]) => {
            asked.push([...texts]);
            await held.pass(texts);
            return texts.map(vectorOf);
        },
    };
}

/**
 * The generation's model as a double, for the brief, the schema step and the records: it names the persons of `persons` the call's
 * prompt shows, as a model copies the tags it reads, and every text it writes carries the call's number among its purpose's, so that a
 * lesson tells which try of a stage wrote what is stored. Each call recorded; a hold of the next call of a purpose.
 */
export function generatingModel(persons: readonly string[], t: TestContext | null = null) {
    const calls: ModelCall[] = [];
    const held = holds<ModelCall>(t);
    const counted = { brief: 0, schema: 0, records: 0 };
    return {
        calls,
        /** The calls of a purpose so far, by its caller's prefix. */
        callsOf: (caller: string) => calls.filter((call) => call.caller.startsWith(caller)).length,
        hold: (caller: string): Held => held.arm((call) => call.caller.startsWith(caller)),
        model: {
            async completeJson(call: ModelCall): Promise<unknown> {
                calls.push(call);
                // The call's number among its purpose's, as it came: a call held and let go later keeps the number it came with.
                const purpose = call.caller.startsWith(BRIEF_CALLER) ? 'brief' : call.caller.startsWith(SCHEMA_CALLER) ? 'schema'
                    : call.caller.startsWith(RECORDS_CALLER) ? 'records' : null;
                if (purpose === null) throw new Error(`the model double has no answer for ${call.caller}`);
                const n = ++counted[purpose];
                await held.pass(call);
                const named = persons.filter((tag) => call.prompt.includes(tag));
                if (purpose === 'brief') {
                    return {
                        title: `TEST brief ${n}`, kind: 'minutes', summary: `TEST The minutes of the meeting ${named.join(' and ')} attended.`,
                        parties: named.map((tag) => ({ tag, role: 'attendee' })), defined_terms: [], sections: ['TEST Minutes'], period: null, attribution: [],
                    };
                }
                if (purpose === 'schema') return { use: ['event'], create: [] };
                return {
                    records: [{
                        type: 'event', fields: { name: `TEST meeting ${n}`, date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
                        participants: named.map((tag) => ({ tag, role: 'attendee' })), statement: `TEST The meeting ${named.join(' and ')} attended, by the call ${n}.`,
                        evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
                    }],
                    passages: [],
                };
            },
        },
    };
}

/**
 * derived.mask on the masker's channel, as a double: each call's texts masked by the masker double on `script` (doubles.ts), with the keys and
 * entries it hands back; its write a namespace of its own, random unless the script names it, its own values the script marks marked a person's,
 * one piece under the call's epoch, no identity; every call recorded, its namespaces, each request's call and registry's generation.
 */
export function derivedMasker(script: MaskerScript = {}) {
    const inner = maskerDouble({ namespace: () => hex(8), ...script });
    const namespaces: string[] = [];
    const generations: Array<{ readonly call: string; readonly generation: number; readonly vetoes: DerivedMaskRequest['vetoes'] }> = [];
    return {
        calls: inner.calls,
        namespaces,
        generations,
        async derivedMask(request: DerivedMaskRequest): Promise<DerivedMaskAnswer> {
            generations.push({ call: request.call, generation: request.registryGeneration, vetoes: request.vetoes });
            const { results, write } = await inner.maskDerived(request.derived, {
                texts: request.source.texts, writes: request.source.writes.map((one) => one.namespace), macs: request.source.macOf.map((at) => request.source.macs[at] ?? []),
                ...(request.source.context === undefined ? {} : { context: request.source.context }),
            });
            namespaces.push(write.namespace);
            return {
                derived: results.map((r) => ({ ...('masked' in r ? { masked: r.masked } : { identifiers: r.identifiers.map((i) => ({ holdsMasked: i.holdsMasked, holdsClear: i.holdsClear })) }),
                    erasureKeys: [...r.erasureKeys], pieceKeys: [...r.pieceKeys], vocabulary: { entries: [...r.vocabulary], ids: [] }, keptEntries: [...r.kept] })),
                namespace: write.namespace, anchors: [], identities: [],
                // The marks of the write's own values alone, as derived.mask's: a value it copies of a source write is that write's to mark.
                tier3Tags: (write.personal ?? []).filter((tag) => parseTags(tag).some((one) => one.kind === 'tier3' && one.namespace === write.namespace))
                    .map((tag) => ({ tag, personal: true })),
                dictionary: [Buffer.from(blobUnder(request.currentEpoch)).toString('base64url')], values: [], epoch: request.currentEpoch,
                maskedBy: '{"schema":"gbtag/1","suite":true}',
                provenance: { call: request.call, sources: request.source.writes.map((one) => ({ memoryId: one.memoryId, namespace: one.namespace })) },
                redactedLarge: 0,
            };
        },
    };
}

/** The doubles of a later stage's ports, one set a lesson. */
export type LaterDoubles = { readonly model: ReturnType<typeof generatingModel>; readonly masker: ReturnType<typeof derivedMasker>; readonly embed: ReturnType<typeof embedder> };

export function laterDoubles(persons: readonly string[], t: TestContext | null = null): LaterDoubles {
    return { model: generatingModel(persons, t), masker: derivedMasker(), embed: embedder(t) };
}

/**
 * A version's stages before `stage` run to their commits on the lesson's client, each claimed by the queue as the commit before it
 * enqueued it, and `stage`'s job claimed and handed back.
 */
export async function throughStages(s: ScratchDatabase, w: StageWorld, written: Received, stage: 2 | 3, doubles: LaterDoubles): Promise<StageJob> {
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed', 'stage 1 committed');
    const [two] = await claimed(s, [stageJob(written, 2)]);
    if (stage === 2) return two!;
    assert.equal((await runStageTwo(laterPorts(w, s.db, doubles), two!)).kind, 'committed', 'stage 2 committed');
    const [three] = await claimed(s, [stageJob(written, 3)]);
    return three!;
}

/** A first stage's ports on `db`: no rotation meets it, so a reseal is the lesson's failure. */
export function firstPorts(w: StageWorld, db: Database, embed: ReturnType<typeof embedder>): StageOnePorts {
    return {
        db, embed: embed.port, now, readTypeMap: (ids) => readTypeMap(db, w.projectId, ids),
        reseal: async () => { throw new Error('a reseal no rotation asked for'); },
    };
}

/** A later stage's ports on `db`, a third stage's records embedded by the vectors' double. */
export function laterPorts(w: StageWorld, db: Database, doubles: LaterDoubles): StageThreePorts {
    return {
        db, model: doubles.model.model, masker: doubles.masker, embedRecords: doubles.embed.port, project: w.project,
        signal: new AbortController().signal, now,
        // A third stage's parts: an attempt's time whole at every look, no wait.
        leftMs: (share) => 600_000 * (1 - share), pause: async () => {}, leadMs: 0,
    };
}

// ------------------------------------------------------------------------------------------------------------- the connections

/**
 * A client of its own through a relay that holds what `options` says (heldRelay.ts) -- a session's message that holds a text, and what
 * follows it; no connection, the cancel requests aside --: one connection, so that its statements are the stage's alone and are each
 * parsed on it the first time it sends them. Closed, and every hold let go, at the lesson's end.
 */
export async function relayed(t: TestContext, s: ScratchDatabase, options: HeldRelayOptions): Promise<{ readonly relay: HeldRelay; readonly db: Database; pid(): Promise<number> }> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const relay = await heldRelay(url.toString(), { holding: 'cancel', ...options });
    const client = connectDatabase(relay.url, { max: 1 });
    t.after(async () => {
        relay.hold(false);
        relay.release();
        await client.close();
        await relay.close();
    });
    return {
        relay, db: client.db,
        pid: async () => Number((await client.db.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`))[0]!.pid),
    };
}

/** What renders a statement's text, to read its first word by. */
const DIALECT = new PgDialect();

/**
 * A client whose transactions and statements are watched: each transaction's end, in order -- 'committed', 'rolled back', or its SQLSTATE
 * (GB011) or its error's name (IngestJobFenced) --, the protocol's end a stage came to where its outcome alone would not say; and the
 * first word of each statement it sends outside a transaction, in order ('UPDATE', 'REINDEX', 'VACUUM'): which client a statement went by.
 * Each transaction opens once `before` has resolved.
 */
export function watched(db: Database, before: () => Promise<void> = async () => {}): { readonly db: Database; readonly ended: string[]; readonly sent: string[] } {
    const ended: string[] = [];
    const sent: string[] = [];
    const proxy = new Proxy(db, {
        get(target, property) {
            if (property === 'transaction') {
                return async (...args: Parameters<Database['transaction']>) => {
                    await before();
                    try {
                        const out = await target.transaction(...args);
                        ended.push('committed');
                        return out;
                    } catch (error) {
                        ended.push(error instanceof TransactionRollbackError ? 'rolled back' : postgresError(error)?.code ?? (error as Error).name);
                        throw error;
                    }
                };
            }
            if (property === 'execute') {
                return (statement: SQLWrapper | string) => {
                    const text = typeof statement === 'string' ? statement : DIALECT.sqlToQuery(statement.getSQL()).sql;
                    sent.push(text.trimStart().split(/\s/u, 1)[0] ?? '');
                    return target.execute(statement);
                };
            }
            const value = Reflect.get(target, property, target) as unknown;
            return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
        },
    });
    return { db: proxy, ended, sent };
}

/** The longest a lesson waits for the snapshots older than an erasure to end: below WAITS, so that its own failure names what holds them. */
const SNAPSHOTS_MS = 15_000;

/** The tries a lesson gives an upkeep, or the step of the Spaces that waits for it: its first, and one after each wait for the older snapshots. */
export const SPACES_TRIES = 3;

/**
 * Resolves once nothing of the lesson's database is older than `horizon` by the erasure's own check (snapshotsBefore), run on `db` -- an
 * autovacuum's ANALYZE among what may be --, the product putting the step of the Spaces off till then: the run told the horizon and each
 * backend that holds a snapshot or an id. Red past SNAPSHOTS_MS, naming them.
 */
export async function snapshotsGone(t: TestContext, s: ScratchDatabase, horizon: string | null, db: Parameters<typeof snapshotsBefore>[0] = s.db): Promise<void> {
    const holding = async (): Promise<string> => JSON.stringify(await s.sql`SELECT pid, datname, backend_type, state, backend_xid::text AS xid,
        backend_xmin::text AS xmin, pg_catalog.left(query, 80) AS query FROM pg_catalog.pg_stat_activity
        WHERE pid <> pg_catalog.pg_backend_pid() AND (backend_xid IS NOT NULL OR backend_xmin IS NOT NULL)`);
    t.diagnostic(`the snapshots older than the horizon ${String(horizon)} waited for, of these: ${await holding()}`);
    const until = performance.now() + SNAPSHOTS_MS;
    while (await snapshotsBefore(db, horizon)) {
        if (performance.now() > until) throw new Error(`held past ${SNAPSHOTS_MS} ms at the horizon ${String(horizon)}: ${await holding()}`);
        await new Promise((resolve) => { setTimeout(resolve, 10); });
    }
}

/** How long a lesson waits for the writers of the whole cluster older than its horizon (clusterPast). */
const CLUSTER_MS = 120_000;

/** The bound of a lesson that waits for them (clusterPast), as long as they may run, then for its own work. */
export const CLUSTER_WAITS = { timeout: CLUSTER_MS + 60_000 };

/**
 * Resolves once a snapshot taken now is past `horizon` in the whole cluster, whose oldest running writer, of any database, is every new
 * snapshot's xmin: a reader the lesson opens after it is newer than `horizon`, which a writer of another database begun before it would
 * not let it be. Red past CLUSTER_MS, naming the writers older.
 */
export async function clusterPast(s: ScratchDatabase, horizon: string): Promise<void> {
    const until = performance.now() + CLUSTER_MS;
    for (;;) {
        const [row] = await s.sql<Array<{ past: boolean }>>`SELECT pg_catalog.pg_snapshot_xmin(pg_catalog.pg_current_snapshot())::text::int8 > ${horizon}::int8 AS past`;
        if (row?.past === true) return;
        if (performance.now() > until) {
            const writers = await s.sql`SELECT pid, datname, state, backend_xid::text AS xid, pg_catalog.left(query, 80) AS query FROM pg_catalog.pg_stat_activity
                WHERE backend_xid IS NOT NULL ORDER BY pg_catalog.age(backend_xid) DESC LIMIT 5`;
            throw new Error(`the cluster not past ${horizon} after ${CLUSTER_MS} ms: ${JSON.stringify(writers)}`);
        }
        await new Promise((resolve) => { setTimeout(resolve, 10); });
    }
}

/**
 * Every upkeep asked so far served by the worker's runner on `db`, passed until no ask waits: a target put off while a snapshot older
 * than its asks is there, any backend's -- an autovacuum's ANALYZE among them --, passed again once none is left at its horizon
 * (snapshotsGone), at the instant its row names. Red on any other put-off, and at a target's SPACES_TRIES-th: the tables and Spaces served.
 */
export async function upkeepServed(t: TestContext, s: ScratchDatabase, db: Database = s.db): Promise<number> {
    let at = Date.now();
    // Passed here alone: its timer never fires, so that a put-off arms no wake of the machine's.
    const runner = createUpkeepRunner({ database: { db } as DatabaseHandle, now: () => at, timer: () => () => {} });
    const putOff = new Map<string, number>();
    try {
        for (let served = await runner.pass(); ; served += await runner.pass()) {
            const [held] = await s.sql<Array<{ target: string; last_failure: string | null; horizon: string; available_at: Date }>>`SELECT kind || ':' || target AS target,
                last_failure, horizon::text AS horizon, available_at FROM core.upkeep_asks WHERE asked > served OR kind = 'index' ORDER BY available_at, kind, target LIMIT 1`;
            if (held === undefined) return served;
            assert.equal(held.last_failure, 'snapshot_held', `${held.target}: put off by a snapshot older than its asks alone`);
            putOff.set(held.target, (putOff.get(held.target) ?? 0) + 1);
            assert.ok(putOff.get(held.target)! < SPACES_TRIES, `${held.target}: put off ${putOff.get(held.target)} times, nothing older than its horizon left after each wait`);
            await snapshotsGone(t, s, held.horizon);
            at = Math.max(Date.now(), held.available_at.getTime());
        }
    } finally {
        await runner.close();
    }
}

/** The pause the runner lets an erasure go for after its `attempts`-th attempt failed: its first, doubled at each attempt, to its last. */
export const pauseOf = (attempts: number): number => Math.min(ERASURE_PAUSE_MS.first * 2 ** Math.max(0, attempts - 1), ERASURE_PAUSE_MS.most);

/** What a lesson reads of an erasure's record to pass it again: its step, attempts, last failure and end, when it is due. */
export type ErasureRecord = {
    readonly step: number; readonly attempts: number; readonly last_failure: string | null; readonly finished: boolean; readonly available_at: Date;
};

/**
 * Passes until `ends` holds of each of `erasureIds`' records, a step of the Spaces put off -- upkeep_pending, the upkeep its stores' step
 * asked still owed, as an older snapshot holds it -- passed again once that upkeep is served, at the retry its record keeps; one that waits
 * for an older erasure left to it. How many erasures the passes took, and how many put-offs they met; any other failure is the lesson's red.
 */
export async function passedUntil(t: TestContext, s: ScratchDatabase, projectId: string, erasureIds: readonly string[], pass: () => Promise<number>,
    clock: { at: number }, ends: (record: ErasureRecord) => boolean = (record) => record.finished): Promise<{ taken: number; putOff: number }> {
    const putOff = new Map<string, number>();
    for (let taken = await pass(); ; taken += await pass()) {
        const open: Array<[string, ErasureRecord]> = [];
        for (const erasureId of erasureIds) {
            const [record] = await s.sql<ErasureRecord[]>`SELECT step, attempts, last_failure, finished_at IS NOT NULL AS finished,
                available_at FROM core.person_erasures WHERE project_id = ${projectId} AND erasure_id = ${erasureId}`;
            if (!ends(record!)) open.push([erasureId, record!]);
        }
        if (open.length === 0) return { taken, putOff: [...putOff.values()].reduce((sum, n) => sum + n, 0) };
        const tried = open.filter(([, record]) => record.attempts > 0);
        assert.ok(tried.length > 0, 'one of them taken');
        let next = clock.at;
        for (const [erasureId, record] of tried) {
            assert.deepEqual([record.step, record.last_failure], [stepsBefore('lexicons'), 'upkeep_pending'], `${erasureId}: put off at the step of the Spaces alone`);
            assert.equal(record.available_at.getTime() - clock.at, pauseOf(record.attempts), `${erasureId}: put off for the runner's pause, the first doubled at each attempt`);
            putOff.set(erasureId, (putOff.get(erasureId) ?? 0) + 1);
            assert.ok(putOff.get(erasureId)! < SPACES_TRIES, `${erasureId}: put off ${putOff.get(erasureId)} times, its upkeep served after each`);
            next = Math.max(next, record.available_at.getTime());
        }
        await upkeepServed(t, s);
        clock.at = next;
    }
}

/** Resolves once `n` backends of the lesson's database wait on a lock; fails at once where `waiter` settles first (waits.ts, heldWaitsReach). */
export const lockWaits = (t: TestContext, s: ScratchDatabase, n: number, what: string, waiter: Promise<unknown>): Promise<void> =>
    heldWaitsReach(t, s.sql, s.name, n, what, waiter);

/**
 * Whether a VACUUM of the lesson's database waits for a page's pin, read where the server says it, until `past` holds -- the vacuum the
 * lesson watches done without waiting -- or `waiter` settles: a reader that let go only at the upkeep's end would hold what that end asks.
 */
export async function pinWaits(t: TestContext, s: ScratchDatabase, past: () => Promise<boolean>, waiter: Promise<unknown>): Promise<boolean> {
    let settled = false;
    waiter.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const rows = await s.sql`SELECT 1 FROM pg_catalog.pg_stat_activity WHERE datname = ${s.name} AND wait_event_type = 'BufferPin'
            AND query LIKE 'VACUUM%'`;
        if (rows.length > 0) return true;
        if (settled || await past()) return false;
        if (t.signal.aborted) throw new Error('no vacuum waited on a pin');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}
