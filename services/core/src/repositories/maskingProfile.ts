// A project's masking profile as the core's statements read it: the column a masking request's first statement reads beside the registry's
// generation (sealedIngestFacts.ts, carriedParts), and the profile it gives, held to the wire's form. Its writer is projects.ts.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { inCategoryOrder, isMaskingProfile, UNSET_PROFILE, type MaskingProfile } from '../../../../packages/masker-wire/src/index.ts';

/** The masking profile of a project's row a statement holds, the one form profileOf reads: its version and the categories it switches off; NULL where it holds none. */
export const profileOfRow = (version: SQLWrapper, off: SQLWrapper): SQL<unknown> =>
    sql`(CASE WHEN ${version} IS NOT NULL THEN pg_catalog.jsonb_build_array(${version}, pg_catalog.to_jsonb(${off})) END)`;

/** The project's masking profile as a column of a statement that holds no row of the project, by its row's key. */
export const profileColumn = (projectId: string | null | SQLWrapper): SQL<unknown> =>
    sql`(SELECT ${profileOfRow(sql`p.masking_version`, sql`p.masking_off`)} FROM core.projects p WHERE p.project_id = ${projectId}::pg_catalog.text)`;

/**
 * The masking profile a statement read, put in the categories' order once, here: every category masked where it read no project, which no
 * masking is then admitted for. A category that is none, or one named twice, is refused: the order holds each one it read, or none is taken.
 */
export function profileOf(value: unknown): MaskingProfile {
    if (value === null || value === undefined) return UNSET_PROFILE;
    const off = Array.isArray(value) && value.length === 2 && Array.isArray(value[1]) ? value[1] as unknown[] : null;
    if (off === null || off.some((c) => typeof c !== 'string')) throw new TypeError('the masking profile read is of no profile\'s form');
    const profile = { version: (value as unknown[])[0], off: inCategoryOrder(off as string[]) };
    if (profile.off.length !== off.length || !isMaskingProfile(profile)) throw new TypeError('the masking profile read is of no profile\'s form');
    return profile;
}
