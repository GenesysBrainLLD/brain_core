// A world for the binding's suites: users, a project and its Spaces, and members, written with SQL into a scratch database, so that a
// suite asks no route for what it starts from. Not its records: a module that ships names core.memories in no SQL text
// (services/core/src/repositories/coreMemoriesInSqlText.test.ts), and a suite's helper ships, so the suites write their rows
// themselves (services/core/src/http/testing/harness.ts runs the binding over it). Here, beside the scratch database, because a
// module that writes SQL belongs to the data layer (`orm-only-in-the-data-layer`, .dependency-cruiser.cjs).

import { sql } from 'drizzle-orm';
import type { ScratchDatabase } from './scratchDatabase.ts';

export function searchWorld(scratch: Pick<ScratchDatabase, 'db'>) {
    const { db } = scratch;
    return {
        async user(subject: string) {
            await db.execute(sql`INSERT INTO core.users (subject) VALUES (${subject}) ON CONFLICT DO NOTHING`);
        },
        async project(projectId: string, owner: string, status: 'active' | 'inactive' | 'suspended' = 'active') {
            await this.user(owner);
            await db.execute(sql`INSERT INTO core.projects (project_id, owner_id, project_name, status)
                VALUES (${projectId}, ${owner}, 'A project', ${status})`);
        },
        async space(projectId: string, spaceId: string) {
            await db.execute(sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, ${spaceId}, 'A Space')`);
        },
        async member(projectId: string, spaceId: string, subject: string) {
            await this.user(subject);
            const [project] = await db.execute<{ owner_id: string }>(sql`SELECT owner_id FROM core.projects WHERE project_id = ${projectId}`);
            await db.execute(sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${projectId}, ${spaceId}, ${subject}, ${project.owner_id})`);
        },
    };
}
