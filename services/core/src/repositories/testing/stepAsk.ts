// A project's identity step asked as its writers ask it (stepAsks.ts), in a statement of its own, for the suites of the queue and of its
// runner: the CTE and the notification that wakes the runner at the statement's commit.

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../../packages/db/src/index.ts';
import { askedStep } from '../stepAsks.ts';

/** The step of `projectId` asked at `at`, its runner told at the commit. */
export async function askStep(db: Executor, projectId: string, at: number): Promise<void> {
    const asked = askedStep(projectId, at);
    await db.execute(sql`WITH ${asked.cte} SELECT ${asked.told} AS told`);
}
