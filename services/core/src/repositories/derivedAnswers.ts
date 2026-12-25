// What a deletion takes was made into: the writes derived from it, which name it among their sources (core.tier3_namespaces.sources), and those
// derived from these, to their end; and the answers, in any thread and any Space, whose completions were shown one of those writes, one of the
// facts taken or words of a document's version taken, whose reads saw that version, or which rest on a version taken of the catalog's
// (core.conversation_messages.source_writes, source_facts, source_versions, source_types), with every later answer of each such thread, which
// reads the answers before it among its last messages. Each answer found is retired in place: its text the note that says why (RETIRED_NOTES), its entries, tags, keys, member, results and
// released answer gone with its sources; its place and its id stay. ONE statement, each level read by an index of the sources, in the
// transaction of the deletion that takes the writes, after the counter or the mark it moved first; every row of a thread the deletion writes,
// those it retires and its own, locked in it as one set in their places' order, so that no taker of a thread's rows in that order waits on it
// while it holds a row past one it then asks.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { batchAdded, keyed } from './stepAsks.ts';

/**
 * The deletion counter of the Space `named` reads, a SELECT of one row at most with the Space's id as `cluster_id`, none moving none, and what else its
 * caller takes, moved by one, the deletion's first lock and its statement's only one, held to its commit: a turn of the Space in flight writes nothing
 * from what the deletion takes (maskedIngest.ts, writeTurn). The row `named` read, and whether its Space has a counter, none once its purge took it.
 */
export async function counterMoved<R extends { readonly cluster_id: string | null }>(tx: Executor, projectId: string, named: SQLWrapper): Promise<(R & { readonly moved: boolean }) | null> {
    const [row] = await tx.execute<R & { readonly moved: boolean }>(sql`WITH named AS MATERIALIZED (${named}),
moved AS (UPDATE core.deletion_counters c SET counter = c.counter + 1 FROM named n WHERE c.project_id = ${projectId} AND c.cluster_id = n.cluster_id RETURNING 1)
SELECT n.*, EXISTS (SELECT 1 FROM moved) AS moved FROM named n`);
    return (row as (R & { readonly moved: boolean }) | undefined) ?? null;
}

/**
 * Why an answer is retired, as the act that retires it knows it: a source it rested on deleted; withheld by the project's masking profile, which
 * masks again what its version left in clear (projects.ts); or rewritten by the erasure of a person it named (storeErasure.ts, erasePersonRows).
 */
export type RetiredBecause = 'deleted' | 'withheld' | 'erased';

/** What a retired answer's row says in place of its text, each later answer of its thread's alike: that it was retired and why, nothing of what it was. */
export const RETIRED_NOTES: Readonly<Record<RetiredBecause, string>> = Object.freeze({
    deleted: 'This answer was retired: a source it rested on was deleted.',
    withheld: "This answer was retired: a source it rested on is withheld by the project's masking profile.",
    erased: 'This answer was retired: a source it rested on named a person whose data was erased.',
});

/** A memory by its Space and its id there. */
export type MemoryPlace = { readonly space: string; readonly id: string };

/**
 * What a deletion takes, as its walk reads it: the namespaces of its writes, its documents' versions (DOCUMENT_VERSION), the ids of its facts, which an
 * answer names where its thread listed one before any stage of it ran, the gestures' copies whose replacement it cleared (storeErasure.ts, bindingsTaken),
 * and the catalog's versions it withdraws or rewrites (TYPE_VERSION), none where absent.
 */
export type Taken = {
    readonly writes: readonly string[]; readonly versions: readonly string[]; readonly facts: readonly string[]; readonly copies: readonly MemoryPlace[];
    readonly types?: readonly string[];
};

/** Nothing taken but the deletion's own rows of a thread, which its walk reads by themselves (walkOf). */
export const NOTHING_TAKEN: Taken = Object.freeze({ writes: [], versions: [], facts: [], copies: [] });

/**
 * The CTE `derived(ns)`, of a statement that opens WITH RECURSIVE: `writes`, and those `seeds` reads, and every write of the project derived from one
 * of them, and from those in turn, each level probing the sources' index (tier3_namespaces_sources_idx) by the namespaces of the level before.
 */
export function derivedOf(projectId: string, writes: readonly string[], seeds: SQL = sql``): SQL {
    return sql`derived(ns) AS (
    SELECT s.ns FROM pg_catalog.unnest(${sql.param([...writes])}::pg_catalog.text[]) AS s(ns)${seeds}
    UNION
    SELECT n.ns FROM derived d JOIN core.tier3_namespaces n ON n.project_id = ${projectId} AND pg_catalog.cardinality(n.sources) > 0 AND n.sources @> ARRAY[d.ns]
)`;
}

/**
 * `writes` and every derived write of the project masked from one of them, and from those in turn, in order: a derived write's dictionary seals the
 * forms of every text its stage sent the masker, those its rows never kept among them.
 */
export async function derivedWrites(tx: Executor, projectId: string, writes: readonly string[]): Promise<string[]> {
    if (writes.length === 0) return [];
    const found = await tx.execute<{ ns: string }>(sql`WITH RECURSIVE ${derivedOf(projectId, writes)}
SELECT d.ns FROM derived d ORDER BY d.ns`);
    return found.map((row) => row.ns);
}

/** No row of a thread of the deletion's own. */
const NO_OWN = sql`SELECT NULL::pg_catalog.text AS cluster_id, NULL::pg_catalog.text AS conversation_id, NULL::pg_catalog.int4 AS position,
    NULL::pg_catalog.text AS ns, false AS place, false AS going WHERE false`;

/** A list of what a deletion took, a value a row. */
const listed = (values: readonly string[]) => sql`SELECT l.v FROM pg_catalog.unnest(${sql.param([...values])}::pg_catalog.text[]) AS l(v)`;
/**
 * How many values of a list the walk looks up at once. An index of lists reads the answers of each value it is asked and holds every answer it finds against all
 * of them, so that a list looked up whole costs its length at every answer: tens of thousands of versions, as a change of the profile withholds, tens of seconds.
 */
const LOOKED_UP_AT_ONCE = 256;
/**
 * The places of the project's answers whose `sources` hold one of `values`, a SELECT of one column: the list in parts, each looked up in the sources' own index,
 * fenced, so that the planner weighs a part it does not know and never its elements one by one, past some hundreds of which it would read every answer of the
 * project instead. An answer two parts find is found twice.
 */
const restingOn = (projectId: string, sources: 'source_writes' | 'source_versions' | 'source_facts' | 'source_types', values: SQL): SQL => sql`SELECT m.cluster_id, m.conversation_id, m.position
    FROM (SELECT pg_catalog.array_agg(n.v) AS part FROM (SELECT v.v, pg_catalog.row_number() OVER () - 1 AS n FROM (${values}) AS v(v)) AS n GROUP BY n.n / ${sql.raw(String(LOOKED_UP_AT_ONCE))}) AS p
    CROSS JOIN LATERAL (SELECT a.cluster_id, a.conversation_id, a.position FROM core.conversation_messages a
        WHERE a.project_id = ${projectId} AND a.role = 'answer' AND pg_catalog.cardinality(a.${sql.raw(sources)}) > 0 AND a.${sql.raw(sources)} && p.part OFFSET 0) AS m`;

/** Past every place of a thread, int4's greatest: where the answers a place retires end (walkOf's `places`). */
const THREAD_END = 2147483647;

/**
 * The walk of `taken` and of `own`, the deletion's own rows of the threads, a SELECT of each one's place, `ns` the write it names, `place` whether its thread's later answers go from it, `going`
 * whether the deletion takes it; CTEs opening WITH RECURSIVE. `held`: every row it writes, of kind 'answer', 'copy' or 'own', locked as one set in their places' order. `cte`: then those answers
 * retired with `because`'s note, the copies unbound, none going, each such thread's generation moved; `told`, `keyed`; `behind`, a thread a turn wrote in after its snapshot (caughtUp).
 */
export function walkOf(projectId: string, taken: Taken, own: SQL = NO_OWN): {
    readonly held: SQL; readonly cte: (because: RetiredBecause) => SQL; readonly told: SQL; readonly keyed: SQL; readonly behind: SQL<Behind[]>;
} {
    const held = sql`own AS (${own}),
${derivedOf(projectId, taken.writes, sql`
    UNION
    SELECT o.ns FROM own o WHERE o.ns IS NOT NULL`)},
resting AS (
    ${restingOn(projectId, 'source_writes', sql`SELECT d.ns FROM derived d`)}
    UNION ALL ${restingOn(projectId, 'source_versions', listed(taken.versions))}
    UNION ALL ${restingOn(projectId, 'source_facts', listed(taken.facts))}
    UNION ALL ${restingOn(projectId, 'source_types', listed(taken.types ?? []))}
    UNION ALL SELECT o.cluster_id, o.conversation_id, o.position FROM own o WHERE o.place
),
-- Each thread from its first such place, once. Handed on as lists, whose length the planner does not weigh: a thread's rows are read by their places, never
-- every message of the table for a deletion it takes for a large one.
threads AS (
    SELECT t.cluster_id, t.conversation_id, t.position FROM (
        SELECT pg_catalog.array_agg(g.cluster_id) AS spaces, pg_catalog.array_agg(g.conversation_id) AS conversations, pg_catalog.array_agg(g.position) AS positions
        FROM (SELECT r.cluster_id, r.conversation_id, pg_catalog.min(r.position) AS position FROM resting r GROUP BY r.cluster_id, r.conversation_id) AS g) AS l
    CROSS JOIN LATERAL ROWS FROM (pg_catalog.unnest(l.spaces), pg_catalog.unnest(l.conversations), pg_catalog.unnest(l.positions)) AS t(cluster_id, conversation_id, position)
),
copied AS (
    SELECT t.cluster_id, t.conversation_id, t.position FROM core.memory_ids c
    JOIN core.conversation_messages t ON t.project_id = c.project_id AND t.cluster_id = c.cluster_id AND t.conversation_id = c.conversation_id
        AND t.family_id = c.turn_message AND t.role = 'turn'
    WHERE c.project_id = ${projectId} AND (c.cluster_id, c.memory_id) IN (SELECT * FROM ROWS FROM (
        pg_catalog.unnest(${sql.param(taken.copies.map((c) => c.space))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(taken.copies.map((c) => c.id))}::pg_catalog.text[])))
        AND t.answer -> 'memory' -> 'publication' ->> 'memoryId' = c.memory_id
),
places AS (
    SELECT t.cluster_id, t.conversation_id, t.position, ${THREAD_END}::pg_catalog.int4 AS last, 'answer'::pg_catalog.text AS kind FROM threads t
    UNION ALL
    SELECT c.cluster_id, c.conversation_id, c.position, c.position, 'copy' FROM copied c
    UNION ALL
    SELECT o.cluster_id, o.conversation_id, o.position, o.position, 'own' FROM own o
),
held AS (
    SELECT m.cluster_id, m.conversation_id, m.position, p.kind, ${keyed(sql`m.erasure_keys`, sql`m.piece_keys`)} AS keyed FROM places p
    JOIN core.conversation_messages m ON m.project_id = ${projectId} AND m.cluster_id = p.cluster_id
        AND m.conversation_id = p.conversation_id AND m.position BETWEEN p.position AND p.last
    WHERE p.kind <> 'answer' OR (m.role = 'answer' AND m.answer <> '{}'::pg_catalog.jsonb)
    ORDER BY m.cluster_id, m.conversation_id, m.position FOR UPDATE OF m
)`;
    const cte = (because: RetiredBecause) => sql`${held},
retired AS (
    UPDATE core.conversation_messages m SET text = ${RETIRED_NOTES[because]}, entries = '{}', tags = '{}', erasure_keys = '{}', piece_keys = '{}', answer = '{}'::pg_catalog.jsonb,
        results = NULL, released = NULL, source_writes = '{}', source_versions = '{}', source_facts = '{}', source_types = '{}'
    FROM held h WHERE m.project_id = ${projectId} AND m.cluster_id = h.cluster_id AND m.conversation_id = h.conversation_id AND m.position = h.position AND h.kind = 'answer'
        AND NOT EXISTS (SELECT 1 FROM own o WHERE o.going AND o.cluster_id = h.cluster_id AND o.conversation_id = h.conversation_id AND o.position = h.position)
    RETURNING m.cluster_id, m.conversation_id
),
seen AS (
    SELECT c.cluster_id, c.conversation_id, c.last_position FROM core.conversations c
    WHERE c.project_id = ${projectId} AND (c.cluster_id, c.conversation_id) IN (SELECT r.cluster_id, r.conversation_id FROM retired r)
),
generations AS (
    SELECT c.cluster_id, c.conversation_id FROM core.conversations c
    WHERE c.project_id = ${projectId} AND (c.cluster_id, c.conversation_id) IN (SELECT r.cluster_id, r.conversation_id FROM retired r)
    ORDER BY c.cluster_id, c.conversation_id FOR NO KEY UPDATE OF c
),
moved_on AS (
    UPDATE core.conversations c SET generation = c.generation + 1 FROM generations g
    WHERE c.project_id = ${projectId} AND c.cluster_id = g.cluster_id AND c.conversation_id = g.conversation_id
    RETURNING c.cluster_id, c.conversation_id, c.last_position
),
unbound AS (
    UPDATE core.conversation_messages m SET answer = m.answer #- '{memory,publication,replaces}' #- '{memory,publication,replacement}'
    FROM held h WHERE m.project_id = ${projectId} AND m.cluster_id = h.cluster_id AND m.conversation_id = h.conversation_id AND m.position = h.position AND h.kind = 'copy'
        AND NOT EXISTS (SELECT 1 FROM own o WHERE o.going AND o.cluster_id = h.cluster_id AND o.conversation_id = h.conversation_id AND o.position = h.position)
    RETURNING 1
)`;
    const keyedTaken = sql`EXISTS (SELECT 1 FROM held h WHERE h.keyed AND (h.kind = 'answer' OR (h.kind = 'own' AND EXISTS (SELECT 1 FROM own o
    WHERE o.going AND o.cluster_id = h.cluster_id AND o.conversation_id = h.conversation_id AND o.position = h.position))))`;
    const behind = sql<Behind[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(o.cluster_id, o.conversation_id, s.last_position)), '[]'::pg_catalog.jsonb)
    FROM moved_on o JOIN seen s ON s.cluster_id = o.cluster_id AND s.conversation_id = o.conversation_id WHERE o.last_position > s.last_position)`;
    return { held, cte, told: sql`(SELECT pg_catalog.count(*) FROM retired)::pg_catalog.int4`, keyed: keyedTaken, behind };
}

/** A thread a turn wrote in after a walk's snapshot, its write committed before the walk took its conversation: its Space, its id, the last place the walk read. */
export type Behind = readonly [space: string, conversation: string, last: number];

/**
 * The answers of the threads `behind` names past the last place its walk read retired with `because`'s note, in one walk more, each thread's conversation the
 * walk's still: what a turn wrote there after the walk's snapshot read it, from an answer the walk retired. How many it retired; none, and no statement, for none.
 */
export async function caughtUp(tx: Executor, projectId: string, behind: readonly Behind[], because: RetiredBecause): Promise<number> {
    if (behind.length === 0) return 0;
    const own = sql`SELECT b.cluster_id, b.conversation_id, b.position, NULL::pg_catalog.text AS ns, true AS place, false AS going FROM ROWS FROM (
    pg_catalog.unnest(${sql.param(behind.map(([space]) => space))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(behind.map(([, conversation]) => conversation))}::pg_catalog.text[]),
    pg_catalog.unnest(${sql.param(behind.map(([, , last]) => last + 1))}::pg_catalog.int4[])) AS b(cluster_id, conversation_id, position)`;
    return (await retireDerived(tx, projectId, NOTHING_TAKEN, because, own)).retired;
}

/** What a walk did: how many answers it retired, and whether it took a key of a name in clear (walkOf, `keyed`). */
export type Retired = { readonly retired: number; readonly keyed: boolean };

/**
 * Whether a walk's statement counts its deletion among the deletions of the project's texts, its project's row taken last (stepAsks.ts, batchAdded): never,
 * its caller's statement after it counting; where the walk took a key; or always, its caller having taken one before it in its transaction.
 */
export type WalkCounted = 'never' | 'keyed' | 'always';

/** How a walk counts its deletion where the deletion is counted in it, the last statement that takes its rows: always where it `took` a key before, else where the walk takes one. */
export const walkCounting = (took: boolean): WalkCounted => (took ? 'always' : 'keyed');

/**
 * Every answer derived from what `taken` names retired with `because`'s note, in one statement (walkOf), with the deletion's `own` rows, which its later statements write, locked in
 * its one set: those resting on a write, a version, a fact or a catalog's version it takes, by the sources' indexes, and in their threads every answer from the first such place on,
 * each copy's turn of rows unbound; then, as `counted` says, its project's row. What it did (Retired); no statement where it has nothing to walk and counts only where keyed.
 */
export async function retireDerived(tx: Executor, projectId: string, taken: Taken, because: RetiredBecause, own?: SQL, counted: WalkCounted = 'never'): Promise<Retired> {
    const nothing = own === undefined && taken.writes.length === 0 && taken.versions.length === 0 && taken.facts.length === 0 && taken.copies.length === 0
        && (taken.types ?? []).length === 0;
    if (nothing && counted !== 'always') return { retired: 0, keyed: false };
    const walk = walkOf(projectId, taken, own);
    const count = batchAdded(projectId, sql`pg_catalog.statement_timestamp()`, sql`SELECT NULL::pg_catalog.text WHERE false`,
        { deletion: false, counted: sql`${counted !== 'never'}::pg_catalog.bool AND (${counted === 'always'}::pg_catalog.bool OR ${walk.keyed})`, after: ['retired', 'unbound'] });
    const [row] = await tx.execute<{ retired: number; keyed: boolean; behind: Behind[] }>(sql`WITH RECURSIVE ${walk.cte(because)},
${count.cte}
SELECT ${walk.told} AS "retired", (SELECT pg_catalog.count(*) FROM held)::pg_catalog.int4 AS "held", ${walk.keyed} AS "keyed", ${walk.behind} AS "behind", ${count.told} AS "told"`);
    return { retired: (row?.retired ?? 0) + await caughtUp(tx, projectId, row?.behind ?? [], because), keyed: row?.keyed === true };
}

/**
 * Every row of the threads the walk of `taken` writes, with `own`, locked as one set in their places' order, and none written (walkOf's `held`): what a taker
 * of the threads' rows that writes them before its walk, as a person's erasure rewrites the messages naming her, takes first, so that it then waits on no row.
 */
export async function walkHeld(tx: Executor, projectId: string, taken: Taken, own: SQL): Promise<void> {
    await tx.execute(sql`WITH RECURSIVE ${walkOf(projectId, taken, own).held}
SELECT (SELECT pg_catalog.count(*) FROM held)::pg_catalog.int4 AS "held"`);
}
