// A project's exit switches as a column of the statement a request makes first (core.exit_switches): the families they forbid and those
// they release to a model, read beside the credential and the project, no statement more. One copy, which the sealed reads' first
// statements, the edge's search admission, the Spaces' list, the read of a key alone and the levels read again carry (spaceReadFacts.ts,
// apiKeys.ts, clearMaterial.ts); the switches' writes are policy.ts's.

import { sql, type SQLWrapper } from 'drizzle-orm';
import { EXIT_FAMILIES, type ExitPolicy } from '../../../../packages/masker-wire/src/index.ts';

/** The switches as their column holds them: each list of families, none where no row holds one. */
type ExitSwitchesColumn = { readonly forbidden: readonly string[] | null; readonly released: readonly string[] | null } | null | undefined;

/**
 * The families a project's switches forbid and those they release, a column of a request's first statement correlated to the project it
 * joins: one probe of the switches' key for both, no statement more, and nothing read where the statement joined no project.
 */
export const exitSwitchesColumn = (projectId: SQLWrapper) => sql<ExitSwitchesColumn>`(SELECT pg_catalog.jsonb_build_object(
        'forbidden', pg_catalog.jsonb_agg(s.family) FILTER (WHERE s.clear_policy = 'forbidden'),
        'released', pg_catalog.jsonb_agg(s.family) FILTER (WHERE s.release_policy = 'on_request'))
    FROM core.exit_switches s WHERE s.project_id = ${projectId})`;

/** The families a statement's column read, each list in EXIT_FAMILIES' order. */
export function exitSwitchesOf(column: ExitSwitchesColumn): Pick<ExitPolicy, 'forbidden' | 'released'> {
    const listed = (families: readonly string[] | null | undefined) => Object.freeze(EXIT_FAMILIES.filter((family) => families?.includes(family) === true));
    return { forbidden: listed(column?.forbidden), released: listed(column?.released) };
}
