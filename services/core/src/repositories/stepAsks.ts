// The ask for a project's identity step: a CTE of a statement its writer makes anyway -- a version's first stage, an administrator's
// operation, an erasure's step of her identities, a document's deletion --, so that no request and no ingest costs a statement more, and
// the notification that wakes the runner at that statement's commit. One more ask counted on the project's row of the queue
// (core.identity_steps), which the next publication serves (identitySteps.ts). And the identities a deletion leaves with none of the rows it took,
// added to that row's day's batch (core.retiring_identities) in its last statement, after its other rows, the row and its step's ask one upsert,
// the deletions' runner told (identityRetirement.ts). A deletion that takes a key of the project's texts is counted on that row as it takes it,
// asking a step or none: what a check of the names kept past their Spaces goes by (erasureMaterial.ts, checkKept).

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { identitySteps } from '../schema/index.ts';
import { instant } from './administration.ts';
import { upkeepAsk } from './upkeep.ts';

/** The channel the identity runner listens on: an ask's statement notifies it at its commit. */
export const IDENTITY_STEPS_CHANNEL = 'core_identity_steps';

/** The channel the deletions' runner listens on: a mark's statement notifies it at its commit, and a statement that adds to a day's batch. */
export const DELETIONS_CHANNEL = 'core_deletions';

/** The period a project's batch waits, from the deletion that begins it: once a day. */
export const RETIREMENT_PERIOD_MS = 86_400_000;

/**
 * An ask for a project's step at `at`, the writer's instant, where `when` holds, as a CTE of its writer's statement, and the column telling the runner; a
 * deletion's kept as one (`deletion`), the generations from before the publication serving it going after it, and counted among the deletions of the project's
 * texts (erasureMaterial.ts, checkKept); an erasure's ids, `erased`, taken out of the day's batch after the row (identityRetirement.ts), its day left to its pass.
 */
export const askedStep = (projectId: string, at: number, { when = sql`true`, deletion = false, erased }: { readonly when?: SQL; readonly deletion?: boolean; readonly erased?: readonly string[] } = {}): { readonly cte: SQL; readonly told: SQL } => ({
    cte: sql`asked_step AS (INSERT INTO core.identity_steps AS s (project_id, available_at, deletion_ask, deletions)
        SELECT ${projectId}, ${instant(at)}, ${deletion ? 1 : null}::pg_catalog.int8, ${Number(deletion)}::pg_catalog.int8 WHERE ${when}
        ON CONFLICT (project_id) DO UPDATE SET requested = s.requested + 1, deletion_ask = CASE WHEN excluded.deletion_ask IS NULL THEN s.deletion_ask ELSE s.requested + 1 END,
            deletions = s.deletions + excluded.deletions
        RETURNING s.project_id)${erased === undefined ? sql`` : sql`,
erased AS (
    DELETE FROM core.retiring_identities r USING asked_step a WHERE r.project_id = a.project_id AND r.identity_id = ANY (${sql.param([...erased])}::pg_catalog.text[])
    RETURNING 1)`}`,
    told: sql`(SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${IDENTITY_STEPS_CHANNEL}, '') FROM asked_step) n)`,
});

/**
 * How a deletion takes its project's rows: whether it asks a deletion's step (askedStep); whether, asking none, it is counted among the deletions of the
 * project's texts all the same (`counted`, a boolean of its statement: it took a key of them); and the CTEs of its statement whose rows it takes first.
 */
export type ProjectRows = { readonly deletion: boolean; readonly counted: SQL; readonly after: readonly string[] };

/** A deletion that asks no step and counts none: what adds identities to the day's batch alone. */
export const BATCH_ALONE: ProjectRows = Object.freeze({ deletion: false, counted: sql`false`, after: [] });

/**
 * The identities `born`, a SELECT of one column, added at `at` to the project's day's batch as CTEs of a deletion's last statement: once the CTEs `after` end, the
 * project's row, a deletion's step asked and the deletion counted as `rows` says and the batch due a period on where none waits, in one upsert; then, once it is read
 * whole though no candidate is, a candidate's row each, stamped with the transaction's id, which none repeats (identityRetirement.ts, letGo); and both runners told.
 */
export function batchAdded(projectId: string, at: SQL, born: SQL, rows: ProjectRows = BATCH_ALONE): { readonly cte: SQL; readonly told: SQL } {
    const { deletion } = rows;
    const after = sql.join(rows.after.map((cte, n) => sql`, (SELECT pg_catalog.count(*) FROM ${sql.identifier(cte)}) AS ${sql.identifier(`after_${n}`)}`), sql``);
    return {
        cte: sql`born AS (SELECT DISTINCT b.id FROM (${born}) AS b(id)),
project_row AS (
    INSERT INTO core.identity_steps AS s (project_id, available_at, requested, served, deletion_ask, deletions, retire_due_at)
    SELECT ${projectId}, ${at}, ${Number(deletion)}::pg_catalog.int8, 0, CASE WHEN ${deletion}::pg_catalog.bool THEN 1 END, CASE WHEN one.counts THEN 1 ELSE 0 END::pg_catalog.int8,
        CASE WHEN EXISTS (SELECT 1 FROM born) THEN ${at} + ${`${RETIREMENT_PERIOD_MS} milliseconds`}::pg_catalog.interval END
    FROM (SELECT ${deletion}::pg_catalog.bool OR (${rows.counted}) AS counts) AS one ${after} WHERE one.counts OR EXISTS (SELECT 1 FROM born)
    ON CONFLICT (project_id) DO UPDATE SET requested = s.requested + excluded.requested,
        deletion_ask = CASE WHEN excluded.deletion_ask IS NULL THEN s.deletion_ask ELSE s.requested + 1 END, deletions = s.deletions + excluded.deletions,
        retire_due_at = coalesce(s.retire_due_at, excluded.retire_due_at)
    RETURNING s.project_id
),
batch_added AS (
    INSERT INTO core.retiring_identities AS r (project_id, identity_id, addition)
    SELECT p.project_id, b.id, pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8 FROM project_row p, born b
    WHERE (SELECT pg_catalog.count(*) FROM project_row) > 0 ORDER BY b.id
    ON CONFLICT (project_id, identity_id) DO UPDATE SET addition = excluded.addition
    RETURNING 1
)`,
        told: sql`(SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${DELETIONS_CHANNEL}, '') FROM (SELECT 1 FROM batch_added LIMIT 1) AS one) AS n)
    + (SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${IDENTITY_STEPS_CHANNEL}, '') FROM project_row WHERE ${deletion}::pg_catalog.bool) AS n)`,
    };
}

/**
 * A version's first stage's ask as the ORM writes it, a CTE of a statement of the ORM's own, the version counted among the deletions of the project's texts
 * where it took a key of them (`counted`); its writer notifies the runner with STEPS_TOLD, in a statement of no parameter it makes anyway, one round trip,
 * which a parameter would make two (packages/db/src/index.ts, StatementPolicy).
 */
export const askedStepOf = (tx: Transaction, projectId: string, at: Date, counted: boolean) => tx.$with('asked_step').as(tx.insert(identitySteps)
    .values({ projectId, availableAt: at, deletions: Number(counted) })
    .onConflictDoUpdate({ target: identitySteps.projectId, set: { requested: sql`${identitySteps.requested} + 1`, deletions: sql`${identitySteps.deletions} + ${Number(counted)}` } })
    .returning({ projectId: identitySteps.projectId }));

/**
 * The deletions of the texts of each of `projects` counted one more, as a CTE of the last statement of a transaction that took keys of them in statements
 * writing no row of theirs (documentStages.ts, retireUnnamed): once the CTEs `after` end, each project's row taken once, in their ids' order.
 */
export function textsCounted(projects: readonly string[], at: number, after: readonly string[]): SQL {
    const ended = sql.join(after.map((cte) => sql`, (SELECT pg_catalog.count(*) FROM ${sql.identifier(cte)}) AS ${sql.identifier(`after_${cte}`)}`), sql``);
    return sql`texts_counted AS (
    INSERT INTO core.identity_steps AS s (project_id, available_at, requested, served, deletions)
    SELECT p.id, ${instant(at)}, 0, 0, 1 FROM pg_catalog.unnest(${sql.param([...new Set(projects)].sort())}::pg_catalog.text[]) AS p(id)${ended} ORDER BY p.id
    ON CONFLICT (project_id) DO UPDATE SET deletions = s.deletions + 1 RETURNING s.project_id
)`;
}

/** The notification of the runner, in no parameter: the channel's name a literal of this module's. */
export const STEPS_TOLD = sql.raw(`pg_catalog.pg_notify('${IDENTITY_STEPS_CHANNEL}', '')`);

/**
 * A deletion's last statement where it makes none of its own, after every row it took: the identities `born` added at `at` to its project's day's batch
 * (batchAdded), then the upkeep of `roots` after them; none where it has neither. The deletion is counted where it took a key of the project's texts in the
 * statement before, which takes its rows (derivedAnswers.ts, retireDerived; documentStages.ts, retireUnnamed).
 */
export async function batchLast(tx: Executor, projectId: string, at: number, born: readonly string[], roots: readonly string[] = []): Promise<void> {
    if (born.length === 0 && roots.length === 0) return;
    const batch = batchAdded(projectId, instant(at), sql`SELECT pg_catalog.unnest(${sql.param([...born])}::pg_catalog.text[])`);
    const upkeep = upkeepAsk({ roots, spaces: [] }, sql`batch_added`);
    await tx.execute(sql`WITH ${batch.cte},
${upkeep.cte}
SELECT ${batch.told} AS "told", (SELECT pg_catalog.count(*) FROM upkeep_asked)::pg_catalog.int4 AS "asked", ${upkeep.told} AS "upkeep"`);
}

/** A row's keys of the names in clear in its texts, `erasure` and `pieces` its columns of them: whether it holds one, which a check of the names kept reads. */
export const keyed = (erasure: SQLWrapper, pieces: SQLWrapper): SQL => sql`(pg_catalog.cardinality(${erasure}) > 0 OR pg_catalog.cardinality(${pieces}) > 0)`;

/** A page's request, `request`, as its job keeps it until it is done: whether its source holds a key of a name in clear, which a check of the names kept reads. */
export const requestKeyed = (request: SQLWrapper): SQL => sql`(pg_catalog.jsonb_array_length(COALESCE(${request} -> 'source' -> 'erasureKeys', '[]'::pg_catalog.jsonb))
    + pg_catalog.jsonb_array_length(COALESCE(${request} -> 'source' -> 'pieceKeys', '[]'::pg_catalog.jsonb)) > 0)`;
