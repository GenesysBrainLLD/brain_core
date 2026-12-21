// A project's identity step in Postgres: asked in a statement its writer makes anyway
// (stepAsks.ts) -- a version's first stage, an administrator's operation, an erasure's step of her identities, a document's deletion --,
// so that no ingest costs a statement more; taken a slice at a time, the oldest availability first, each slice put back behind the
// others; its inputs read in one snapshot, outside any lock, and what it computed from named by their fingerprint; its slice's rows
// written under the project's erasure mark, held and compared with the one it read, so that nothing masked before an erasure lands after
// it; and its generation published under the mark and the lock of identities only where the inputs read again there are the ones it
// computed from, or those with documents added since, whose asks leave the step due, so that a flow of documents never holds it back.

import { createHash } from 'node:crypto';
import { and, asc, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { parseTags, type ParsedTag, type Span } from '../../../../packages/gbtag/src/index.ts';
import { STEP_INPUTS_MOST_BYTES, type IdentityStepAnswer, type IdentityStepRequest, type SealedRow, type StepInput } from '../../../../packages/masker-wire/src/index.ts';
import { documents, passages } from '../schema/index.ts';
import { instant } from './administration.ts';
import { stepsBefore } from './erasureInventory.ts';
import { RETIREMENT_WAITS, markThenLock, publishGeneration } from './identityGenerations.ts';
import { blob, namedValues, readStepInputsOf, valuesOf, wires, type ValueRow } from './identityInputs.ts';
import { IDENTITY_STEPS_CHANNEL } from './stepAsks.ts';
import { askUpkeep } from './upkeep.ts';
import { textList } from './registryWrite.ts';
import { erasureMarkColumn, erasureMarkHeld, erasureMarkOf, type WrapRow } from './sealedIngestFacts.ts';

/** The step's archives, by the list of an answer that names their stale rows: each a root of the upkeep where a publication took rows of it out. */
const ARCHIVES = { judgments: 'identity_judgments', proposals: 'identity_proposals', keys: 'identity_keys' } as const;

/** A tag with an id, as the grammar parses it. */
type Tier12Tag = Extract<ParsedTag, { readonly kind: 'tier12' }> & Span;

/**
 * A step taken: its project, the ask it serves, its lease, and the slices that failed in a row before it; and, read before its lease is registered at
 * the masker, the project's erasure mark and whether a forget may still come that puts down whatever lease the masker holds then: an erasure's that moved
 * the mark, or a deletion's whose ask the step serves, each told the masker after its commit.
 */
export type StepClaim = {
    readonly projectId: string; readonly requested: number; readonly lease: string; readonly attempts: number; readonly reading: StepReading | null;
    readonly mark: number | null; readonly forgetting: boolean; readonly retiring: boolean;
};

/** The steps done of an erasure that moves its project's mark no more and is still to have the masker forget: from the one after her identities' own to the forget's (erasureInventory.ts). */
const FORGET_TO_COME = { from: stepsBefore('registry') + 1, to: stepsBefore('forget') } as const;

/** The documents a step's first slice read, which its next slices read again alone: their greatest receipt ticket and their fingerprint. */
export type StepReading = { readonly ticket: number; readonly documents: string };

/** The most projects one statement of a runner's start reads and asks: the rows it holds until it ends. */
export const PROJECTS_ASKED_AT_ONCE = 1_000;

/**
 * A step asked at `at` of each project whose newest generation `runtime` did not compute -- another runtime's, or the manual links' alone --
 * and of each that holds a name and no generation, one asked and not served yet asked no more: what a runner's start asks, the projects
 * in the order of their ids, `atOnce` a statement, so that an operation's ask of one waits for one statement at most; how many it asked.
 */
export async function askStepsOfOtherRuntimes(db: Executor, runtime: string, at: number, atOnce = PROJECTS_ASKED_AT_ONCE): Promise<number> {
    let asked = 0;
    let after = '';
    for (;;) {
        const [row] = await db.execute<{ asked: number; seen: number; last: string | null }>(sql`WITH page AS (
    SELECT p.project_id FROM core.projects p WHERE p.project_id > ${after} ORDER BY p.project_id LIMIT ${atOnce}
),
newest AS (
    SELECT p.project_id, g.runtime, g.project_id IS NOT NULL AS published FROM page p
    LEFT JOIN LATERAL (SELECT n.project_id, n.runtime FROM core.identity_generations n WHERE n.project_id = p.project_id ORDER BY n.generation DESC LIMIT 1) g ON true
),
asked AS (
    INSERT INTO core.identity_steps AS s (project_id, available_at)
    SELECT n.project_id, ${instant(at)} FROM newest n WHERE n.runtime IS DISTINCT FROM ${runtime}::pg_catalog.text
        AND (n.published OR EXISTS (SELECT 1 FROM core.entity_identity e WHERE e.project_id = n.project_id AND e.entity_class = 'name'))
    ON CONFLICT (project_id) DO UPDATE SET requested = s.requested + 1 WHERE s.requested <= s.served RETURNING s.project_id
)
SELECT (SELECT pg_catalog.count(*) FROM asked)::pg_catalog.int4 AS asked,
    (SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${IDENTITY_STEPS_CHANNEL}, '') FROM asked) t) AS told,
    (SELECT pg_catalog.count(*) FROM page)::pg_catalog.int4 AS seen, (SELECT pg_catalog.max(p.project_id) FROM page p) AS last`);
        asked += row?.asked ?? 0;
        if (row === undefined || row.seen < atOnce || row.last === null) return asked;
        after = row.last;
    }
}

/**
 * The step asked and not served whose availability is the oldest, under a lease of `leaseMs`, with its project's mark, whether an erasure of it or a
 * deletion whose ask it serves is still to have the masker forget its slices, and whether any project's generations from before a deletion are due to
 * go (identityGenerations.ts), read in the same statement; null where none is due.
 */
export async function claimIdentityStep(db: Executor, at: number, leaseMs: number): Promise<StepClaim | null> {
    const [row] = await db.execute<{ project_id: string; requested: string; lease_id: string; attempts: number; ticket: string | null; documents: string | null;
        mark: string | null; forgetting: boolean; retiring: boolean }>(sql`UPDATE core.identity_steps s
SET lease_id = pg_catalog.gen_random_uuid(), lease_expires_at = ${instant(at + leaseMs)}
WHERE s.project_id = (SELECT d.project_id FROM core.identity_steps d WHERE d.requested > d.served AND d.available_at <= ${instant(at)}
    AND (d.lease_id IS NULL OR d.lease_expires_at <= ${instant(at)}) ORDER BY d.available_at, d.project_id LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING s.project_id, s.requested::pg_catalog.text AS requested, s.lease_id::pg_catalog.text AS lease_id, s.attempts,
    s.reading_ticket::pg_catalog.text AS ticket, s.reading_documents AS documents, ${erasureMarkColumn(sql`s.project_id`)} AS mark,
    (EXISTS (SELECT 1 FROM core.person_erasures e WHERE e.project_id = s.project_id AND e.finished_at IS NULL
        AND e.step BETWEEN ${FORGET_TO_COME.from}::pg_catalog.int2 AND ${FORGET_TO_COME.to}::pg_catalog.int2)
        OR (s.deletion_ask IS NOT NULL AND s.deletion_ask > s.served)) AS forgetting,
    EXISTS (SELECT 1 FROM (${RETIREMENT_WAITS}) r WHERE r.wait <= 0) AS retiring`);
    if (row === undefined) return null;
    const reading = row.ticket === null || row.documents === null ? null : { ticket: Number(row.ticket), documents: row.documents };
    return { projectId: row.project_id, requested: Number(row.requested), lease: row.lease_id, attempts: row.attempts, reading, mark: erasureMarkOf(row.mark), forgetting: row.forgetting,
        retiring: row.retiring };
}

/**
 * The first instant a step is due, or a project's generations from before a deletion (identityGenerations.ts), or null: what the runner's one timer is
 * armed for. The steps' instants are the runners' own, the generations' a wait the database counts, added to the clock of `now`; no parameter, so
 * that a statement every pass sends takes the round trips of one that has none.
 */
export async function nextStepDue(db: Executor, now: () => number): Promise<number | null> {
    const [row] = await db.execute<{ at: Date | string | null; wait: string | null }>(sql`SELECT pg_catalog.min(GREATEST(s.available_at, COALESCE(s.lease_expires_at, s.available_at))) AS at,
    (SELECT pg_catalog.min(r.wait) FROM (${RETIREMENT_WAITS}) r)::pg_catalog.text AS wait FROM core.identity_steps s WHERE s.requested > s.served`);
    const due = [...(row?.at == null ? [] : [new Date(row.at).getTime()]), ...(row?.wait == null ? [] : [now() + Number(row.wait)])];
    return due.length === 0 ? null : Math.min(...due);
}

/** A step whose inputs pass what the masker holds (STEP_INPUTS_MOST_BYTES): read no further, let go as too large. */
export class StepTooLarge extends Error {}

/** What a step computes from, read in one snapshot: the masker's request but its budget and its parts, the mark it read, the inputs' fingerprint, and its documents' reading. */
export type StepRead = { readonly request: Omit<IdentityStepRequest, 'budgetMs' | 'staged'>; readonly mark: number; readonly fingerprint: string; readonly reading: StepReading };

/** The fingerprint of a step's inputs: each document present at its version, the erasure mark, every administrator's input. */
export function inputsFingerprint(present: ReadonlyArray<{ readonly id: string; readonly version: number }>, mark: number, inputs: readonly StepInput[]): string {
    const docs = present.map((d) => `${d.id}@${d.version}`).sort();
    return createHash('sha256').update(JSON.stringify({ documents: docs, mark, inputs }), 'utf8').digest('hex');
}

/** The documents present of a project: each at the version a reader sees, one whose first stage committed, with its receipt's ticket. */
const presentOf = (db: Executor, projectId: string) => db.select({ id: documents.documentId, version: documents.version, ticket: documents.receivedTicket })
    .from(documents).where(and(eq(documents.projectId, projectId), gt(documents.version, 0))).orderBy(asc(documents.documentId));

/** The fingerprint of documents at their versions, whatever their order. */
const documentsFingerprint = (docs: ReadonlyArray<{ readonly id: string; readonly version: number }>): string =>
    createHash('sha256').update(JSON.stringify(docs.map((d) => `${d.id}@${d.version}`).sort()), 'utf8').digest('hex');

/** The least bytes of JSON a passage, a dictionary's piece and an archive's row add to a step's request beside their ids, text and sealed bytes. */
const JSON_BYTES = { passage: 74, piece: 3, row: 23 } as const;

/**
 * Everything a step of `projectId` computes from, in one read-only snapshot: the roots; the documents present (a step resumed, those its
 * first slice read where they stand so), their passages, each one's write with its dictionary and wraps; each name identity they name,
 * with a value of its canonical and its wraps; the inputs and the types they name; the three archives whole; the mark, under no lock.
 */
export async function readStepInputs(db: Database, projectId: string, reading: StepReading | null = null, mostBytes = STEP_INPUTS_MOST_BYTES): Promise<StepRead> {
    return db.transaction(async (tx) => {
        const all = await presentOf(tx, projectId);
        // A document received after the first slice's read is the next step's, so that a flow of them never holds this one back.
        const kept = reading === null ? null : all.filter((d) => d.ticket <= reading.ticket);
        const bound = kept !== null && documentsFingerprint(kept) === reading!.documents ? reading!.ticket : null;
        const present = (bound === null ? all : kept!).map((d) => ({ id: d.id, version: d.version }));
        const ticket = (bound === null ? all : kept!).reduce((most, d) => Math.max(most, d.ticket), 0);
        // What the request will hold at the least -- the passages read, with their ids and text, their writes' dictionaries and the archives'
        // rows, in base64 and JSON -- and nothing it never reads, a brief's or a record's dictionary: past the bound, let go before it is read.
        // A version a change of the masking profile withheld is read by no step, as by no reader (documents.withheld_at).
        const readable = and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId), eq(documents.version, passages.version),
            isNull(documents.withheldAt), bound === null ? undefined : lte(documents.receivedTicket, bound));
        const [text] = await tx.select({
            bytes: sql<string>`coalesce(pg_catalog.sum(pg_catalog.octet_length(${passages.text}) + pg_catalog.octet_length(${passages.documentId})
                + pg_catalog.octet_length(${passages.tier3Ns}) + ${JSON_BYTES.passage}::pg_catalog.int4), 0)::pg_catalog.text`,
            namespaces: sql<string[]>`coalesce(pg_catalog.array_agg(DISTINCT ${passages.tier3Ns}), '{}'::pg_catalog.text[])`,
        }).from(passages).innerJoin(documents, readable).where(and(eq(passages.projectId, projectId), isNotNull(passages.tier3Ns)));
        const [size] = await tx.execute<{ bytes: string }>(sql`SELECT ((SELECT coalesce(pg_catalog.sum(pg_catalog.ceil(pg_catalog.octet_length(d.ciphertext) * 4 / 3.0)
        + ${JSON_BYTES.piece}::pg_catalog.int4), 0) FROM core.family_tier3_dictionaries d WHERE d.project_id = ${projectId} AND d.ns = ANY(${textList(text!.namespaces)}))
    + (SELECT coalesce(pg_catalog.sum(pg_catalog.ceil(pg_catalog.octet_length(j.sealed) * 4 / 3.0) + pg_catalog.octet_length(j.key) + ${JSON_BYTES.row}::pg_catalog.int4), 0)
        FROM core.identity_judgments j WHERE j.project_id = ${projectId})
    + (SELECT coalesce(pg_catalog.sum(pg_catalog.ceil(pg_catalog.octet_length(p.sealed) * 4 / 3.0) + pg_catalog.octet_length(p.key) + ${JSON_BYTES.row}::pg_catalog.int4), 0)
        FROM core.identity_proposals p WHERE p.project_id = ${projectId})
    + (SELECT coalesce(pg_catalog.sum(pg_catalog.ceil(pg_catalog.octet_length(k.sealed) * 4 / 3.0) + pg_catalog.octet_length(k.key) + ${JSON_BYTES.row}::pg_catalog.int4), 0)
        FROM core.identity_keys k WHERE k.project_id = ${projectId}))::pg_catalog.text AS bytes`);
        if (Number(text?.bytes ?? 0) + Number(size?.bytes ?? 0) > mostBytes) throw new StepTooLarge();
        const rows = await tx.select({
            document: passages.documentId, version: passages.version, page: passages.page, ordinal: passages.ordinal, namespace: passages.tier3Ns,
            text: passages.text, tags: passages.tags,
        }).from(passages).innerJoin(documents, readable).where(eq(passages.projectId, projectId)).orderBy(asc(passages.documentId), asc(passages.ordinal));
        const namespaces = [...new Set(rows.map((r) => r.namespace).filter((ns): ns is string => ns !== null))].sort();
        // Every tag's id with one: the statement keeps those of a name's identity alone.
        const ids = [...new Set(rows.flatMap((r) => r.tags.flatMap(parseTags)).filter((tag): tag is Tier12Tag => tag.kind === 'tier12').map((tag) => tag.id))].sort();
        const values = namedValues(projectId, ids);
        const [material] = await tx.execute<{
            mark: string | null; roots: WrapRow[];
            writes: Array<{ ns: string; space: string; family: string; epoch: number; pieces: string[]; wraps: WrapRow[] }>;
            identities: ValueRow[];
        }>(sql`WITH write AS (
    SELECT d.ns, pg_catalog.min(d.cluster_id) AS space, pg_catalog.min(d.memory_id) AS family,
        pg_catalog.array_agg(pg_catalog.encode(d.ciphertext, 'hex') ORDER BY d.piece) AS pieces,
        pg_catalog.min(((pg_catalog.get_byte(d.ciphertext, 1)::pg_catalog.int8 << 24) | (pg_catalog.get_byte(d.ciphertext, 2) << 16)
            | (pg_catalog.get_byte(d.ciphertext, 3) << 8) | pg_catalog.get_byte(d.ciphertext, 4)))::pg_catalog.int4 AS epoch
    FROM core.family_tier3_dictionaries d WHERE d.project_id = ${projectId} AND d.ns = ANY(${textList(namespaces)}) GROUP BY d.ns
),
${values.cte}
SELECT ${erasureMarkColumn(projectId)} AS mark,
    (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.counter DESC, w.key_id), '[]'::pg_catalog.json)
        FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = '' AND w.purpose = 1) AS roots,
    (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_object('ns', x.ns, 'space', x.space, 'family', x.family, 'epoch', x.epoch, 'pieces', x.pieces,
        'wraps', (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.json)
            FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = x.space AND w.counter = x.epoch AND w.purpose IN (2, 4))) ORDER BY x.ns), '[]'::pg_catalog.json)
        FROM write x) AS writes,
    ${values.column} AS identities`);
        // The archives as rows, never one aggregate: no ceiling of the database's on a value bounds what a project keeps.
        const archived = await tx.execute<{ list: 'judgments' | 'proposals' | 'keys'; key: string; sealed: Uint8Array }>(sql`SELECT 'judgments' AS list, j.key, j.sealed
FROM core.identity_judgments j WHERE j.project_id = ${projectId}
UNION ALL SELECT 'proposals', p.key, p.sealed FROM core.identity_proposals p WHERE p.project_id = ${projectId}
UNION ALL SELECT 'keys', k.key, k.sealed FROM core.identity_keys k WHERE k.project_id = ${projectId}
ORDER BY 1, 2`);
        const rowsOf = (list: string): SealedRow[] => archived.filter((r) => r.list === list).map((r) => ({ key: r.key, sealed: Buffer.from(r.sealed).toString('base64url') }));
        const read = await readStepInputsOf(tx, projectId);
        const { inputs } = read;
        const mark = erasureMarkOf(material?.mark);
        if (mark === null) throw new TypeError('the project holds no erasure mark');
        return {
            mark,
            fingerprint: inputsFingerprint(present, mark, inputs),
            reading: { ticket, documents: documentsFingerprint(present) },
            request: {
                workspace: projectId, roots: wires(material?.roots ?? []), generation: read.version, documents: present,
                writes: (material?.writes ?? []).map((w) => ({ namespace: w.ns, space: w.space, family: w.family, epoch: w.epoch, wraps: wires(w.wraps), dictionary: w.pieces.map(blob) })),
                passages: rows.filter((r) => r.namespace !== null).map((r) => ({ document: r.document, version: r.version, page: r.page, ordinal: r.ordinal, namespace: r.namespace!, text: r.text })),
                identities: valuesOf(material?.identities ?? []),
                types: [...read.types].map(([id, type]) => ({ id, type })),
                inputs,
                keys: rowsOf('keys'), judgments: rowsOf('judgments'), proposals: rowsOf('proposals'),
            },
        };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

/** What a slice's write came to: its generation published, current or behind documents added since, its rows kept and the step put back, or nothing kept, by why. */
export type SliceWritten = { readonly outcome: 'published'; readonly generation: number; readonly current: boolean } | { readonly outcome: 'resumed' | 'moved' | 'fenced' };

/** Whether the documents present are those read with others added: each read at its version still, none gone. */
function onlyAdded(read: ReadonlyArray<{ readonly id: string; readonly version: number }>, present: ReadonlyArray<{ readonly id: string; readonly version: number }>): boolean {
    const versions = new Map(present.map((d) => [d.id, d.version] as const));
    return present.length > read.length && read.every((d) => versions.get(d.id) === d.version);
}

const rowsTable = (rows: readonly SealedRow[]) => sql`ROWS FROM (pg_catalog.unnest(${textList(rows.map((r) => r.key))}),
    pg_catalog.unnest(${textList(rows.map((r) => Buffer.from(r.sealed, 'base64url').toString('hex')))})) AS r(key, hex)`;

/** The slice's new rows, each once, a row of a key the archive holds left as it is: memory, keyed by what it holds. */
async function keepRows(tx: Transaction, projectId: string, answer: IdentityStepAnswer): Promise<void> {
    await tx.execute(sql`WITH judged AS (
    INSERT INTO core.identity_judgments (project_id, key, sealed) SELECT ${projectId}, r.key, pg_catalog.decode(r.hex, 'hex') FROM ${rowsTable(answer.judgments)}
    ON CONFLICT (project_id, key) DO NOTHING RETURNING 1
),
proposed AS (
    INSERT INTO core.identity_proposals (project_id, key, sealed) SELECT ${projectId}, r.key, pg_catalog.decode(r.hex, 'hex') FROM ${rowsTable(answer.proposals)}
    ON CONFLICT (project_id, key) DO NOTHING RETURNING 1
),
indexed AS (
    INSERT INTO core.identity_keys (project_id, key, sealed) SELECT ${projectId}, r.key, pg_catalog.decode(r.hex, 'hex') FROM ${rowsTable(answer.keys)}
    ON CONFLICT (project_id, key) DO NOTHING RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM judged) + (SELECT pg_catalog.count(*) FROM proposed) + (SELECT pg_catalog.count(*) FROM indexed) AS kept`);
}

/** The step put back behind the others at `at`, its lease let go: served up to `served` where a publication answered that ask. */
const putBack = (tx: Executor, claim: StepClaim, at: number, served: number | null, reading: StepReading | null) => tx.execute(sql`UPDATE core.identity_steps
SET lease_id = NULL, lease_expires_at = NULL, available_at = ${instant(at)}, attempts = 0, last_failure = NULL,
    served = ${served === null ? sql`served` : sql`GREATEST(served, ${served}::pg_catalog.int8)`},
    reading_ticket = ${reading?.ticket ?? null}::pg_catalog.int8, reading_documents = ${reading?.documents ?? null}::pg_catalog.text
WHERE project_id = ${claim.projectId} AND lease_id = ${claim.lease}::pg_catalog.uuid`);

/**
 * A slice's answer in one transaction, the mark held and, to publish, the identities' lock: its lease lost, nothing (`fenced`); the mark
 * moved, the step put back, nothing kept (`fenced`); its rows kept; past its budget, put back with its reading (`resumed`); done, published
 * on the inputs and as the generation it computed for, its asks served, or behind documents added since, each ask left due; else `moved`.
 */
export async function writeSlice(db: Database, claim: StepClaim, read: StepRead, answer: IdentityStepAnswer, at: number): Promise<SliceWritten> {
    const { projectId } = claim;
    return db.transaction(async (tx) => {
        const [first] = answer.publication === null
            ? await tx.execute<{ mark: string }>(sql`SELECT ${erasureMarkHeld(projectId, 'line')}::pg_catalog.text AS mark`)
            : await tx.execute<{ mark: string }>(markThenLock(projectId, sql``, 'shared', 'line'));
        // The lease read again in a statement of its own, so of a snapshot taken once the mark and the lock are held, and its row locked: a
        // lease another runner took over while this one waited is lost, and none is taken over before this one ends.
        const held = await tx.execute(sql`SELECT 1 FROM core.identity_steps s WHERE s.project_id = ${projectId} AND s.lease_id = ${claim.lease}::pg_catalog.uuid
FOR UPDATE`);
        if (first === undefined || held.length === 0) return { outcome: 'fenced' as const };
        // Its inputs read before an erasure that committed since: nothing of them kept, the step put back to be computed again at once.
        if (erasureMarkOf(first.mark) !== read.mark) {
            await putBack(tx, claim, at, null, null);
            return { outcome: 'fenced' as const };
        }
        await keepRows(tx, projectId, answer);
        if (answer.publication === null) {
            await putBack(tx, claim, at, null, read.reading);
            return { outcome: 'resumed' as const };
        }
        const present = await presentOf(tx, projectId);
        const { inputs, version } = await readStepInputsOf(tx, projectId);
        // Behind documents added since its read, its classes are those of the documents it read, a new one's names their own until the next step.
        const current = inputsFingerprint(present, read.mark, inputs) === read.fingerprint;
        if (version !== read.request.generation
            || (!current && !(onlyAdded(read.request.documents, present) && inputsFingerprint(read.request.documents, read.mark, inputs) === read.fingerprint))) {
            await putBack(tx, claim, at, null, null);
            return { outcome: 'moved' as const };
        }
        const [stale] = await tx.execute<Record<keyof typeof ARCHIVES, number>>(sql`WITH judged AS (DELETE FROM core.identity_judgments j WHERE j.project_id = ${projectId} AND j.key = ANY(${textList(answer.stale.judgments)}) RETURNING 1),
proposed AS (DELETE FROM core.identity_proposals p WHERE p.project_id = ${projectId} AND p.key = ANY(${textList(answer.stale.proposals)}) RETURNING 1),
indexed AS (DELETE FROM core.identity_keys k WHERE k.project_id = ${projectId} AND k.key = ANY(${textList(answer.stale.keys)}) RETURNING 1)
SELECT (SELECT pg_catalog.count(*) FROM judged)::pg_catalog.int4 AS judgments, (SELECT pg_catalog.count(*) FROM proposed)::pg_catalog.int4 AS proposals,
    (SELECT pg_catalog.count(*) FROM indexed)::pg_catalog.int4 AS keys`);
        const generation = await publishGeneration(tx, projectId, answer.publication.links,
            { inputsFingerprint: read.fingerprint, runtime: answer.fingerprint, state: answer.publication.state },
            { at: read.request.generation, keys: answer.publication.names });
        await putBack(tx, claim, at, current ? claim.requested : null, null);
        // The upkeep asked of each archive the publication took rows out of, whatever made them stale -- a version replaced, a document or a
        // Space deleted, another runtime --, and of no other, in the transaction's last statement, as a deletion asks its own, so that the
        // asks' rows every project's publication shares are held only to its commit.
        const touched = Object.entries(ARCHIVES).filter(([list]) => (stale?.[list as keyof typeof ARCHIVES] ?? 0) > 0).map(([, table]) => table);
        if (touched.length > 0) await askUpkeep(tx, { roots: touched, spaces: [] });
        return { outcome: 'published' as const, generation, current };
    });
}

/**
 * Before each part of a slice and its call: its lease counted again from `at`, `leaseMs` more, where the slice still holds it, so that it
 * covers what the slice sends, however many parts; and the project's mark read in the same statement: `held`, `moved` where an erasure
 * committed since the slice's read of `mark`, `lost` where another runner took the step.
 */
export async function leaseAgain(db: Executor, claim: StepClaim, mark: number, at: number, leaseMs: number): Promise<'held' | 'moved' | 'lost'> {
    const [row] = await db.execute<{ mark: string | null }>(sql`UPDATE core.identity_steps s SET lease_expires_at = ${instant(at + leaseMs)}
WHERE s.project_id = ${claim.projectId} AND s.lease_id = ${claim.lease}::pg_catalog.uuid RETURNING ${erasureMarkColumn(sql`s.project_id`)} AS mark`);
    if (row === undefined) return 'lost';
    return erasureMarkOf(row.mark) === mark ? 'held' : 'moved';
}

/** Whether an erasure of the project committed since a read of its mark `mark`: the mark read again in a statement of its own, under no lock. */
export async function markMovedSince(db: Executor, projectId: string, mark: number): Promise<boolean> {
    const [row] = await db.execute<{ mark: string | null }>(sql`SELECT ${erasureMarkColumn(projectId)} AS mark`);
    return erasureMarkOf(row?.mark) !== mark;
}

/** A step whose read an erasure overtook before its call put back at once, its lease let go and its reading forgotten, as a fenced write puts it. */
export async function putBackOvertaken(db: Executor, claim: StepClaim, at: number): Promise<void> {
    await putBack(db, claim, at, null, null);
}

/** A slice that failed: the step let go with its code, taken again after `pauseMs`, its failures in a row counted. */
export async function releaseStep(db: Executor, claim: StepClaim, failure: string, at: number, pauseMs: number): Promise<void> {
    await db.execute(sql`UPDATE core.identity_steps SET lease_id = NULL, lease_expires_at = NULL, available_at = ${instant(at + pauseMs)},
    attempts = attempts + 1, last_failure = ${failure}
WHERE project_id = ${claim.projectId} AND lease_id = ${claim.lease}::pg_catalog.uuid`);
}
