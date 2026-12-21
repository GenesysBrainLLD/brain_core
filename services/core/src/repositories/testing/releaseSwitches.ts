// A project's release of its names switched on, as an administrator's change of its policy leaves its rows (repositories/policy.ts): what
// a lesson of a search's mark needs before a name may be shown a model, every family's release being forbidden by default. Suites only.

import { RELEASE_FAMILIES } from '../../../../../packages/masker-wire/src/index.ts';
import type { ScratchDatabase } from './scratchDatabase.ts';

/** Switches on the release of `families` of `projectId`, every name's by default, each family's exit kept as its row holds it. */
export async function releaseNames(scratch: Pick<ScratchDatabase, 'sql'>, projectId: string, families: readonly string[] = RELEASE_FAMILIES): Promise<void> {
    await scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy)
        SELECT ${projectId}, f, 'on_request', 'on_request' FROM pg_catalog.unnest(${[...families]}::pg_catalog.text[]) AS f
        ON CONFLICT (project_id, family) DO UPDATE SET release_policy = 'on_request'`;
}
