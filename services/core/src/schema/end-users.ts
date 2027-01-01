// end-users -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is its
// rendering. An app's end user: an id the server mints for the app whose key asks, and nothing of the person -- the app keeps which of its
// users each id is. A request that names one in GB-End-User finds her row, of the key's app and not deleted, in the statement it makes
// first (repositories/endUsers.ts, namedEndUser).

import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { holds } from './columns.ts';
import { purgeChecks } from './core-hierarchy.ts';
import { apps } from './identity-access.ts';
import { core } from './schemas.ts';

/** An end user's id: 'eu_' and 24 lowercase hex, the kernel's END_USER_FORMAT, held equal to it by endUserColumns.test.ts. */
export const END_USER_ID_FORMAT = '^eu_[a-f0-9]{24}$';

export const endUsers = core.table("end_users", {
    endUserId: holds('end_user', text("end_user_id")).notNull().primaryKey(), // PK: 'eu_' and 12 bytes of a CSPRNG in lowercase hex, minted at its creation.
    projectId: holds('id', text("project_id")).notNull(), // With app_id, the app it is of: FK to core.apps ON DELETE CASCADE.
    appId: holds('id', text("app_id")).notNull(), // The app whose key minted it, the only one whose keys name it.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the creation's Idempotency-Key: with the app, its operation, so that a retry finds the same id; of her own id once deleted, the operation free again.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When it was minted.
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'date' }), // When her app's key deleted her: from its commit no request names her, and the worker deletes what she wrote, then this row (repositories/deletions.ts).
    purgeAttempts: integer("purge_attempts").notNull().default(0), // The worker's steps of her deletion put off in a row, each counted once it failed; 0 again at a step that commits.
    purgeFailure: holds('closed', text("purge_failure")), // What put its last step off (PURGE_FAILURES); none since a step committed.
    purgeAvailableAt: timestamp("purge_available_at", { withTimezone: true, mode: 'date' }), // When the worker takes her deletion again after that step's pause; none, as soon as it is due.
    purgeOwed: boolean("purge_owed").notNull().default(false), // Whether a step of her deletion committed since its upkeep was last asked: set by each step's claim, kept by its commit alone; a put-off asks the upkeep where the claim read it set, and clears it (repositories/deletions.ts).
}, (t) => [
    foreignKey({
        name: "end_users_app_fk",
        columns: [t.projectId, t.appId],
        foreignColumns: [apps.projectId, apps.appId],
    }).onDelete('cascade'), // An end user is her app's, and goes with its project.
    uniqueIndex("end_users_operation_uq").on(t.projectId, t.appId, t.idempotencyKeyDigest), // One end user an operation of the app; it leads the FK.
    index("end_users_deleted_idx").on(t.deletedAt, t.endUserId).where(sql`deleted_at IS NOT NULL`), // The worker's claim: the end users deleted and not purged yet, the longest ago first.
    check("end_users_end_user_id_format_chk", sql.raw(`end_user_id ~ '${END_USER_ID_FORMAT}'`)), // The minted form, written from END_USER_ID_FORMAT.
    check("end_users_operation_chk", sql`idempotency_key_digest ~ '^[a-f0-9]{64}$'`), // A SHA-256, in lowercase hex.
    check("end_users_deleted_chk", sql`deleted_at IS NULL OR deleted_at >= created_at`), // Never deleted before she was minted.
    purgeChecks('end_users'), // PURGE_FAILURES, written from it.
]);
