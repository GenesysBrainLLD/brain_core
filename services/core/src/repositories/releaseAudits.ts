// The line of a release (services/core/src/schema/release-audits.ts), a writing expression another statement embeds, as a request's
// served_in_clear line is embedded (clearMaterial.ts): written in the statement before the marked names are shown a model in clear, so
// that no release goes unaudited, and only where the project's row holds the incarnation it names -- none for a project gone or made anew.
// Its term, on the statement's clock, is the later of the audit's year and the destination's days with an access request's time, and no
// deletion of its project shortens it: the worker's sweep takes it then (auditSweep.ts). releaseAudits.test.ts holds the term exactly.

import { SQL, sql, type SQLWrapper } from 'drizzle-orm';

/** The audit's year: the least a release's line is kept, as any act's. */
const AUDIT_YEAR = sql`interval '365 days'`;

/**
 * How long a line keeps a release past the days its destination may keep what it was shown: an access request's time, the month and the
 * two more the GDPR gives an answer to one (art. 12(3)), so that who was shown what is said to whoever asks while it may be held.
 */
const ACCESS_REQUEST = sql`interval '3 months'`;

/** A release as its line names it. */
export type ReleaseLine = {
    /** The request's project, and the incarnation it was admitted under. */
    readonly project: { readonly id: string; readonly incarnation: string };
    /** Who it is served to: a subject, or a key by its lineage. */
    readonly actor: { readonly kind: 'subject' | 'api_key'; readonly id: string };
    /** Where the clear goes, by credential: the request's served_in_clear line's target path. */
    readonly releasedTo: string;
    /** The tags of the names shown, each once: as given, or an expression of the statement that embeds the line. */
    readonly tags: readonly string[] | SQL<string[]>;
    /** The destination's name, and the days it may keep what it is shown, as its settings declare them. */
    readonly destination: string;
    readonly retentionDays: number;
};

/**
 * The INSERT of a release's line, for a statement to embed as a CTE: written where the project's row holds the incarnation named and, beside
 * a statement's levels' row (`l`), where its condition holds; its term the later of a year and the destination's days with an access
 * request's time past the statement's instant; its id handed back.
 */
export function releaseAudited(line: ReleaseLine, under?: { readonly levels: SQLWrapper; readonly where: SQL }): SQL {
    const { project, actor } = line;
    const tags = line.tags instanceof SQL ? line.tags : sql`${sql.param([...line.tags])}::pg_catalog.text[]`;
    return sql`INSERT INTO core.release_audits (project_ref, project_incarnation_id, actor_kind, actor_id, released_to, tags, destination, expires_at)
        SELECT p.project_id, p.incarnation_id, ${actor.kind}, ${actor.id}, ${line.releasedTo}, ${tags}, ${line.destination},
            GREATEST(pg_catalog.now() + ${AUDIT_YEAR}, pg_catalog.now() + pg_catalog.make_interval(days => ${line.retentionDays}::pg_catalog.int4) + ${ACCESS_REQUEST})
        FROM core.projects p ${under === undefined ? sql`` : sql`CROSS JOIN ${under.levels} l`}
        WHERE p.project_id = ${project.id} AND p.incarnation_id = ${project.incarnation}::pg_catalog.uuid ${under === undefined ? sql`` : sql`AND ${under.where}`}
        RETURNING id`;
}
