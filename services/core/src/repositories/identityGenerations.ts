// A generation of a project's identities, published whole: in one transaction, its own row, a row
// of core.identity_roots for each identity that is not its own root, and its classes' name keys (core.identity_names,
// services/masker/src/identity/names.ts); the newest generation of a project is its current one, so a request reads one generation or the next,
// never a part of either. Two publications of one project wait for each other on its lock. One no longer current is kept GENERATION_KEPT_MS at
// least, from a statement after the commit that made it so: a later publication deletes it with its rows once one two above it was published
// that long ago, so that a transaction held open shortens no bound; with no later one it stays, but where a deletion asked the newest, whose
// documents it read: the identity runner deletes it then (retireGenerations). The bound counts on the database's clock, which a forward jump
// shortens: a request whose generation is then deleted is refused at its next statement that reads it (passageSearch.ts, GB013) and served when
// retried. It holds the project's erasure mark before the lock, and names it; a person's erasure takes from every generation kept the classes
// she joined and their keys (identityClasses.ts, eraseIdentities).

import { sql, type SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../../../../packages/db/src/index.ts';
import { CLASS_IDENTITIES_MOST, type IdentityLink, type NameKeyRow } from '../../../../packages/masker-wire/src/index.ts';
import { inTransaction } from './postgresError.ts';
import { textList } from './registryWrite.ts';
import { ErasureMarkMissing, erasureMarkHeld, erasureMarkOf } from './sealedIngestFacts.ts';
import { askUpkeep } from './upkeep.ts';

/** The wire's: what a generation publishes of each identity, and the most a class holds, one copy for the masker's classes and this. */
export { CLASS_IDENTITIES_MOST, type IdentityLink };

/**
 * How long a generation no longer current is kept: past the longest answer the core allows, ANSWER_REQUEST_MS and the boundary's grace,
 * and past the edge's, EDGE_ANSWER_DEADLINE_MS from its arrival, its admission within it.
 */
export const GENERATION_KEPT_MS = 120_000;

/**
 * How long after its instant a deletion's publication lets the generations before it be: GENERATION_KEPT_MS from its commit, which comes
 * after that instant by the rest of its transaction, a few statements each bounded well under as long again.
 */
export const RETIRED_AFTER_MS = 2 * GENERATION_KEPT_MS;

const ID = /^[0-9a-f]{16}$/u;
const NAME_KEY = /^nk1_[0-9a-f]{64}$/u;

/** The key of the lock of identities of the project `projectId` names. */
const identityKey = (projectId: string | SQL): SQL => sql`pg_catalog.hashtextextended(pg_catalog.json_build_array('identity', ${projectId}::pg_catalog.text)::pg_catalog.text, 0)`;

/** The project's lock of identities, one copy: what a publication takes, and what a writer of its inputs takes before it reads them. */
export const identityLock = (projectId: string): SQL => sql`pg_catalog.pg_advisory_xact_lock(${identityKey(projectId)})`;

/**
 * The project's erasure mark held, then its lock of identities taken, in one statement: the lock is taken on the row the mark's hold
 * returns, so that a writer waiting for an erasure holds no lock an erasure would wait for. The mark held, as a column `mark`; no row, no
 * mark. `alone` for an operation that writes a veto, in the erasures' `line` for a slice of the step (sealedIngestFacts.ts, erasureMarkHeld).
 */
export const markThenLock = (projectId: string, columns: SQL = sql``, hold: 'shared' | 'alone' = 'shared', during: 'line' | 'wait' = 'wait'): SQL => sql`WITH held AS (
    SELECT ${erasureMarkHeld(projectId, during, hold)}::pg_catalog.int8 AS mark)
    SELECT h.mark::pg_catalog.text AS mark, ${identityLock(projectId)}${columns} FROM held h WHERE h.mark IS NOT NULL`;

/** The mark a statement of markThenLock held: ErasureMarkMissing where it returned no row, a broken database. */
export function heldMark(rows: ReadonlyArray<{ readonly mark: unknown }>): number {
    const mark = rows.length === 0 ? null : erasureMarkOf(rows[0]!.mark);
    if (mark === null) throw new ErasureMarkMissing();
    return mark;
}

/** What a generation keeps of the step its scores came from: the inputs it computed from, the judge's runtime, its sealed state; none, the manual links'. */
export type GenerationStep = { readonly inputsFingerprint: string | null; readonly runtime: string | null; readonly state: string | null };
const NO_STEP: GenerationStep = { inputsFingerprint: null, runtime: null, state: null };
const DIGEST = /^[0-9a-f]{64}$/u;

/** The links of one generation, or a TypeError before any statement: each identity of 16 hex once, under another, no root itself linked, no class past its bound. */
function checkLinks(links: readonly IdentityLink[]): void {
    const ids = new Set<string>();
    const members = new Map<string, number>();
    for (const { id, root } of links) {
        if (typeof id !== 'string' || !ID.test(id) || typeof root !== 'string' || !ID.test(root)) throw new TypeError('a link names two identities, each 16 lowercase hex');
        if (id === root) throw new TypeError('an identity its own root has no link');
        if (ids.has(id)) throw new TypeError('an identity has one root in a generation');
        ids.add(id);
        members.set(root, (members.get(root) ?? 1) + 1);
    }
    if (links.some(({ root }) => ids.has(root))) throw new TypeError('a root is its own root: no link names it as an identity');
    if ([...members.values()].some((n) => n > CLASS_IDENTITIES_MOST)) throw new TypeError(`a class holds at most ${CLASS_IDENTITIES_MOST} identities`);
}

/** A generation's name keys and the generation the masker computed them for (services/masker/src/identity/names.ts); none by default. */
export type GenerationNames = { readonly at: number; readonly keys: readonly NameKeyRow[] };
const NO_NAMES: GenerationNames = Object.freeze({ at: 0, keys: [] });

/**
 * Publishes the project's next generation in the caller's transaction, under the project's lock: its row, naming the erasure mark held, a
 * row a link, a row a name key where it is the generation they were computed for; then each kept one past its time deleted, as the head of
 * this file says. One a project a transaction, GB014 for a second.
 */
export async function publishGeneration(tx: Transaction, projectId: string, links: readonly IdentityLink[], step: GenerationStep = NO_STEP,
    names: GenerationNames = NO_NAMES): Promise<number> {
    checkLinks(links);
    if (names.keys.some(({ key, entity }) => !NAME_KEY.test(key) || !ID.test(entity))) throw new TypeError('a name key is nk1_ and 64 lowercase hex, its identity 16');
    if ((step.inputsFingerprint !== null && !DIGEST.test(step.inputsFingerprint)) || (step.runtime !== null && !DIGEST.test(step.runtime))) {
        throw new TypeError('a fingerprint is 64 lowercase hex');
    }
    const state = step.state === null ? null : Buffer.from(step.state, 'base64url');
    // The project marked on the transaction, as the transitions are (genesysbrain.transitions), with the lock it takes.
    const marked = sql`pg_catalog.string_to_array(COALESCE(pg_catalog.current_setting('genesysbrain.identity_published', true), ''), ',')`;
    const project = sql`pg_catalog.md5(${projectId}::pg_catalog.text)`;
    const held = heldMark(await tx.execute<{ mark: string }>(markThenLock(projectId, sql`,
        CASE WHEN ${project} = ANY (${marked}) THEN core.raise_gb('GB014', NULL)
            ELSE pg_catalog.set_config('genesysbrain.identity_published', pg_catalog.array_to_string(${marked} || ${project}, ','), true) IS NOT NULL END AS once`)));
    const [row] = await tx.execute<{ generation: string }>(sql`
WITH next AS (
    SELECT COALESCE(pg_catalog.max(g.generation), 0) + 1 AS generation, pg_catalog.clock_timestamp() AS at
    FROM core.identity_generations g WHERE g.project_id = ${projectId}
),
own AS (
    INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark, inputs_fingerprint, runtime, state)
    SELECT ${projectId}, n.generation, n.at, ${held}::pg_catalog.int8, ${step.inputsFingerprint}::pg_catalog.text, ${step.runtime}::pg_catalog.text,
        ${state}::pg_catalog.bytea FROM next n
    RETURNING generation
),
linked AS (
    INSERT INTO core.identity_roots (project_id, generation, entity_id, root_id)
    SELECT ${projectId}, o.generation, l.entity_id, l.root_id
    FROM own o, ROWS FROM (pg_catalog.unnest(${textList(links.map((l) => l.id))}), pg_catalog.unnest(${textList(links.map((l) => l.root))})) AS l(entity_id, root_id)
    RETURNING 1
),
named AS (
    INSERT INTO core.identity_names (project_id, generation, key, entity_id)
    SELECT ${projectId}, o.generation, n.key, n.entity_id
    FROM own o, ROWS FROM (pg_catalog.unnest(${textList(names.keys.map((n) => n.key))}), pg_catalog.unnest(${textList(names.keys.map((n) => n.entity))})) AS n(key, entity_id)
    WHERE o.generation = ${names.at}::pg_catalog.int8
    RETURNING 1
),
gone AS (
    DELETE FROM core.identity_generations o
    WHERE o.project_id = ${projectId} AND o.generation + 1 < (
        SELECT pg_catalog.max(k.generation) FROM core.identity_generations k, next n
        WHERE k.project_id = ${projectId} AND k.published_at <= n.at - ${GENERATION_KEPT_MS}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval)
    RETURNING 1
)
SELECT o.generation::pg_catalog.text AS generation, (SELECT pg_catalog.count(*) FROM linked) AS linked, (SELECT pg_catalog.count(*) FROM named) AS named,
    (SELECT pg_catalog.count(*) FROM gone) AS gone
FROM own o`);
    return Number(row!.generation);
}

/** The newest generation of the project `projectId` names, with its instant. */
const newestOf = (projectId: SQL): SQL => sql`SELECT g.generation, g.published_at FROM core.identity_generations g WHERE g.project_id = ${projectId} ORDER BY g.generation DESC LIMIT 1`;

/** When the generations before the newest, published at `n.published_at`, go: RETIRED_AFTER_MS after it, written in the statement, which a worker's every pass sends. */
const RETIRED_AT = sql.raw(`n.published_at + ${RETIRED_AFTER_MS}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval`);

/**
 * How long, in milliseconds, until the generations from before a deletion's publication are due to go, of each project the publication served, as a
 * query of `wait`, nought or less where they are: by the database's clock, which dates the publication, for a caller to add to its own. No parameter.
 */
export const RETIREMENT_WAITS: SQL = sql`SELECT pg_catalog.ceil(EXTRACT(EPOCH FROM ${RETIRED_AT} - pg_catalog.clock_timestamp()) * 1000)::pg_catalog.int8 AS wait
    FROM core.identity_steps s CROSS JOIN LATERAL (${newestOf(sql`s.project_id`)}) n WHERE s.deletion_ask <= s.served`;

/** The tables a generation's deletion takes rows of, its upkeep's roots. */
const GENERATION_ROOTS = ['identity_generations', 'identity_roots', 'identity_names'];

/**
 * The generations from before a deletion's publication deleted with their rows, of the first project due (RETIREMENT_WAITS) that can be taken, their
 * upkeep asked where any went: whether one went so. Its lock of identities, then its step's row, in the order a publication takes them, each tried
 * and never waited for: a project another transaction holds either of is passed over, and the next one due is tried.
 */
export async function retireGenerations(db: Database): Promise<boolean> {
    return inTransaction(db, async (tx) => {
        const [row] = await tx.execute<{ settled: number; gone: number }>(sql`WITH due AS MATERIALIZED (
    SELECT s.project_id, n.generation FROM core.identity_steps s CROSS JOIN LATERAL (${newestOf(sql`s.project_id`)}) n
    WHERE s.deletion_ask <= s.served AND ${RETIRED_AT} <= pg_catalog.clock_timestamp() ORDER BY s.project_id
),
free AS MATERIALIZED (
    SELECT d.project_id, d.generation FROM due d
    CROSS JOIN LATERAL (SELECT 1 FROM core.identity_steps h WHERE h.project_id = d.project_id AND h.deletion_ask <= h.served FOR UPDATE SKIP LOCKED) held
    WHERE pg_catalog.pg_try_advisory_xact_lock(${identityKey(sql`d.project_id`)}) LIMIT 1
),
gone AS (DELETE FROM core.identity_generations o USING free f WHERE o.project_id = f.project_id AND o.generation < f.generation RETURNING 1),
settled AS (UPDATE core.identity_steps s SET deletion_ask = NULL FROM free f WHERE s.project_id = f.project_id RETURNING 1)
SELECT (SELECT pg_catalog.count(*) FROM settled)::pg_catalog.int4 AS settled, (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS gone`);
        if ((row?.gone ?? 0) > 0) await askUpkeep(tx, { roots: GENERATION_ROOTS, spaces: [] });
        return (row?.settled ?? 0) > 0;
    });
}
