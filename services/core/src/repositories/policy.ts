// A project's policy of the clear, written in Postgres: its switches, a family's exit each and a name's release beside it
// (core.exit_switches). ONE STATEMENT each, its caller's read carried beside it (administration.ts, administrationCallerCte), two round
// trips. The read reads the switches for whoever administers the project. The change is conditioned on the administrator's session as its
// caller's read found it, decided once (ADMINISTERING_CALLER): with another key's proof, a data session, a session revoked or a role lost, it
// writes nothing. It locks the rows of the families it names, in their names' order, writes each from the levels it locked, a row none
// holds at the defaults where it names none, and each level that changes with its audit line -- who, when on the database's clock as it is
// written, before and after, kept as long as the project --, so that a change asked again writes no line, two at once each write their own
// in the order they took the row, and each is answered the levels it set. A row another change made after its snapshot it can neither lock
// nor read: the statement runs again, which reads it.

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { CLEAR_LEVELS, EXIT_FAMILIES, RELEASE_FAMILIES, type ClearLevel, type ExitFamily, type ReleaseFamily } from '../../../../packages/masker-wire/src/index.ts';
import type { SessionProof } from '../session/ports.ts';
import { ADMINISTERING_CALLER, administrationCallerCte, administrationCallerOf, CALLER_COLUMNS, type AdministrationCaller, type AdministrationCallerRow } from './administration.ts';
import { errorChain } from './postgresError.ts';

/** A policy's statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class PolicyStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a project's policy's statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'PolicyStoreFailure';
        this.code = code;
    }
}

/**
 * A project's switches: every family's exit, on request where no row says otherwise, and each name's release to a model, forbidden
 * where none does.
 */
export type PolicySwitches = {
    readonly families: Readonly<Record<ExitFamily, ClearLevel>>;
    readonly release: Readonly<Record<ReleaseFamily, ClearLevel>>;
};

/** What a change asks: each family named set to its exit, each name named set to its release, the others kept; neither named, nothing. */
export type PolicyAsked = {
    readonly families?: Readonly<Partial<Record<ExitFamily, ClearLevel>>>;
    readonly release?: Readonly<Partial<Record<ReleaseFamily, ClearLevel>>>;
};

/** The switches as a statement's column holds them, a row each -- its family, exit and release --: none where the project holds no row. */
type SwitchRows = ReadonlyArray<readonly [ExitFamily, ClearLevel, ClearLevel]>;

/** The switches from the rows read, and the levels a change set over them. */
function switchesOf(rows: SwitchRows | null | undefined, asked?: PolicyAsked): PolicySwitches {
    const held = new Map((rows ?? []).map(([family, exit, release]) => [family, { exit, release }]));
    return Object.freeze({
        families: Object.freeze(Object.fromEntries(EXIT_FAMILIES.map((family) => [family, asked?.families?.[family] ?? held.get(family)?.exit ?? 'on_request']))),
        release: Object.freeze(Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, asked?.release?.[family] ?? held.get(family)?.release ?? 'forbidden']))),
    }) as PolicySwitches;
}

const switchesColumn = (projectId: string) => sql`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(s.family, s.clear_policy, s.release_policy) ORDER BY s.family), '[]'::pg_catalog.jsonb)
    FROM core.exit_switches s WHERE s.project_id = ${projectId} AND (SELECT c.administers FROM caller c))`;

async function rowsOf<T>(db: Executor, statement: ReturnType<typeof sql>): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new PolicyStoreFailure(e.code);
        }
        throw new PolicyStoreFailure(null);
    }
}

/** What a read of the policy came to: its caller, and the switches, read for an administrator alone. */
export type PolicyRead = { readonly caller: AdministrationCaller; readonly switches: PolicySwitches };

/** The policy of `projectId` for the caller the session `proof` names, in one statement: its switches, read where it administers the project. */
export async function readPolicy(db: Executor, proof: SessionProof, projectId: string): Promise<PolicyRead> {
    const [row] = await rowsOf<AdministrationCallerRow & { readonly switches: SwitchRows }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS}, ${switchesColumn(projectId)} AS "switches" FROM caller`);
    return { caller: administrationCallerOf(row), switches: switchesOf(row?.switches) };
}

/**
 * What a change of the policy came to: its caller, and its switches -- those it names as it set them --, none where it wrote nothing for
 * want of a live project; the families a level of which it changed.
 */
export type PolicyChange = { readonly caller: AdministrationCaller; readonly switches: PolicySwitches | null; readonly changed: readonly ExitFamily[] };

const isLevel = (level: string): level is ClearLevel => (CLEAR_LEVELS as readonly string[]).includes(level);

/**
 * Sets the levels `asked` names for the administrator the session `proof` names, and answers each as it set it, the others as the change
 * found them; for any other caller nothing, its row saying why. Run again where another change inserted a row named first: each run again
 * finds one more of the rows named, which no change takes out while the project lives, so that it ends.
 */
export async function changePolicy(db: Executor, proof: SessionProof, projectId: string, asked: PolicyAsked): Promise<PolicyChange> {
    const families: ExitFamily[] = [];
    const exits: Array<ClearLevel | null> = [];
    const releases: Array<ClearLevel | null> = [];
    for (const family of EXIT_FAMILIES) {
        const exit = asked.families?.[family];
        const release = (RELEASE_FAMILIES as readonly string[]).includes(family) ? asked.release?.[family as ReleaseFamily] : undefined;
        if (exit === undefined && release === undefined) continue;
        if ((exit !== undefined && !isLevel(exit)) || (release !== undefined && !isLevel(release))) throw new RangeError('a level of the clear is on_request or forbidden');
        families.push(family);
        exits.push(exit ?? null);
        releases.push(release ?? null);
    }
    const statement = sql`WITH ${administrationCallerCte(db, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
live AS (SELECT p.project_id FROM core.projects p WHERE p.project_id = ${projectId} AND p.deleted_at IS NULL AND EXISTS (SELECT 1 FROM admin) FOR KEY SHARE),
asked AS (SELECT a.family, a.clear_policy, a.release_policy FROM ROWS FROM (pg_catalog.unnest(${sql.param(families)}::pg_catalog.text[]),
    pg_catalog.unnest(${sql.param(exits)}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(releases)}::pg_catalog.text[])) AS a (family, clear_policy, release_policy)),
held AS (
    SELECT s.family, s.clear_policy, s.release_policy FROM core.exit_switches s
    WHERE s.project_id = ${projectId} AND EXISTS (SELECT 1 FROM live) AND s.family IN (SELECT a.family FROM asked a) ORDER BY s.family FOR UPDATE
),
updated AS (
    UPDATE core.exit_switches AS s SET clear_policy = coalesce(a.clear_policy, h.clear_policy), release_policy = coalesce(a.release_policy, h.release_policy)
    FROM held h JOIN asked a ON a.family = h.family
    WHERE s.project_id = ${projectId} AND s.family = h.family AND (a.clear_policy <> h.clear_policy OR a.release_policy <> h.release_policy)
    RETURNING s.project_id, s.family, h.clear_policy AS clear_was, s.clear_policy, h.release_policy AS release_was, s.release_policy
),
added AS (
    INSERT INTO core.exit_switches AS s (project_id, family, clear_policy, release_policy)
    SELECT l.project_id, a.family, coalesce(a.clear_policy, 'on_request'), coalesce(a.release_policy, 'forbidden') FROM asked a CROSS JOIN live l
    WHERE a.family NOT IN (SELECT h.family FROM held h) ORDER BY a.family
    ON CONFLICT (project_id, family) DO NOTHING
    RETURNING s.project_id, s.family, 'on_request' AS clear_was, s.clear_policy, 'forbidden' AS release_was, s.release_policy
),
lines AS (
    SELECT w.project_id, w.family, c.action, c.path, c.was, c.now FROM (SELECT * FROM updated UNION ALL SELECT * FROM added) AS w
    CROSS JOIN LATERAL (VALUES ('exit_switch_changed', 'exit_switches:' || w.family, w.clear_was, w.clear_policy),
        ('release_switch_changed', 'release_switches:' || w.family, w.release_was, w.release_policy)) AS c (action, path, was, now)
    WHERE c.was <> c.now
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, after_state, occurred_at, expires_at)
    SELECT x.project_id, 'subject', a.subject, x.action, 'exit_switches', x.path, x.was, x.now, pg_catalog.clock_timestamp(), 'infinity'::pg_catalog.timestamptz
    FROM lines x CROSS JOIN admin a ORDER BY x.family, x.action
    RETURNING id
)
SELECT ${CALLER_COLUMNS}, EXISTS (SELECT 1 FROM live) AS "live", ${switchesColumn(projectId)} AS "switches",
    (SELECT coalesce(pg_catalog.jsonb_agg(DISTINCT x.family ORDER BY x.family), '[]'::pg_catalog.jsonb) FROM lines x) AS "changed",
    EXISTS (SELECT 1 FROM live) AND EXISTS (SELECT 1 FROM asked a WHERE a.family NOT IN (SELECT h.family FROM held h) AND a.family NOT IN (SELECT d.family FROM added d)) AS "raced"
FROM caller`;
    const changed = new Set<ExitFamily>();
    for (;;) {
        const [row] = await rowsOf<AdministrationCallerRow & { readonly live: boolean; readonly switches: SwitchRows; readonly changed: ExitFamily[]; readonly raced: boolean }>(db, statement);
        const caller = administrationCallerOf(row);
        if (row?.live !== true) return { caller, switches: null, changed: [] };
        for (const family of row.changed) changed.add(family);
        if (!row.raced) return { caller, switches: switchesOf(row.switches, asked), changed: Object.freeze([...changed].sort()) };
    }
}
