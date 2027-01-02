// identity-operations -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql
// is its rendering. What an operation of a project's administrator on its identities' classes answered, kept under the operation's key, so
// that the request asked again with its key is answered what the operation did, nothing written or published
// (services/core/src/repositories/identityInputs.ts records it beside the operation's inputs).

import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { holds, notBlank } from './columns.ts';
import { projects } from './core-hierarchy.ts';
import { core } from './schemas.ts';

export const identityOperations = core.table("identity_operations", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; FK to projects ON DELETE CASCADE.
    saidBy: holds('account', text("said_by")).notNull(), // The administrator whose operation it is, a subject: no FK, so that what they did outlives them.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the operation's Idempotency-Key: with its administrator, the operation.
    requestFingerprint: holds('person', text("request_fingerprint")).notNull(), // Whether a request naming the operation again is the same request: a digest of its ids.
    outcome: holds('person', jsonb("outcome")).notNull(), // What it answered: the generation it published, the classes of the identities it named, the links refused among them.
    recordedAt: timestamp("recorded_at", { withTimezone: true, mode: 'date' }).notNull(), // The database's clock at its record, the clock its bound is counted on.
}, (t) => [
    primaryKey({ name: "identity_operations_pk", columns: [t.projectId, t.saidBy, t.idempotencyKeyDigest] }),
    foreignKey({
        name: "identity_operations_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its operations' outcomes.
    index("identity_operations_recorded_idx").on(t.projectId, t.recordedAt), // The outcomes past their bound, which the next record of the project deletes.
    check("identity_operations_said_by_chk", notBlank('said_by')), // The identity port's own rule for a subject.
    check("identity_operations_digests_chk", sql`idempotency_key_digest ~ '^[0-9a-f]{64}$' AND request_fingerprint ~ '^[0-9a-f]{64}$'`), // Two SHA-256s.
    check("identity_operations_outcome_chk", sql`pg_catalog.jsonb_typeof(outcome) = 'object'`), // An answer, never a bare value.
]);
