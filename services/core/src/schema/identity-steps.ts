// identity-steps -- part of the schema, which is the source. Edit the tables here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// their rendering. The queue of a project's identity steps, one row a project however many documents asked for one, which keeps its day's
// batch's day, and the batch's candidates, a row each; and the step's three archives, which the core keeps and never reads -- each row
// found by an HMAC under a key of the masker's, the rest sealed under another (services/masker/src/identity/archives.ts): no score, pair
// judged, shared key or text in clear, and no row holds a text.

import { sql } from 'drizzle-orm';
import { bigint, boolean, check, foreignKey, index, integer, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { bytea, holds } from './columns.ts';
import { projects } from './core-hierarchy.ts';
import { core } from './schemas.ts';

/** The codes an attempt of a step fails by, the last one kept on its row: a statement's, the masker's, the judge's, a lease lost, another's. */
export const IDENTITY_STEP_FAILURES = ['statement', 'masker_unavailable', 'masker_refused', 'judge_unavailable', 'too_large', 'lease_lost', 'unknown'] as const;

const list = (values: readonly string[]) => `(${values.map((v) => `'${v}'`).join(',')})`;

/** The fixed bytes of a row the masker seals under its K_archive (services/masker/src/identity/archives.ts): a version, a nonce and a tag. */
export const ARCHIVE_FIXED_BYTES = 29;

/**
 * A sealed row's length, as the masker seals it: ARCHIVE_FIXED_BYTES around content padded to a power of two from 64 bytes to the bound of
 * 64 KiB, past the bound to a multiple of it.
 */
export function sealedShape(column: string) {
    const content = `(pg_catalog.octet_length(${column}) - ${ARCHIVE_FIXED_BYTES})`;
    return sql.raw(`${content} >= 64 AND CASE WHEN ${content} <= 65536 THEN (${content} & (${content} - 1)) = 0 ELSE ${content} % 65536 = 0 END`);
}

/**
 * A project's identity step, asked by each document's first stage, each manual operation and each erasure: `requested` counts the asks,
 * `served` the one the last publication answered, so that an ask while a step runs is served by the next. Taken by the oldest availability,
 * a slice at a time, each slice put back behind the others, so that no project's steps starve another's.
 */
export const identitySteps = core.table("identity_steps", {
    projectId: holds('id', text("project_id")).notNull(), // The key; FK to projects ON DELETE CASCADE.
    requested: bigint("requested", { mode: 'number' }).notNull().default(1), // The asks for a step, counted from 1.
    served: bigint("served", { mode: 'number' }).notNull().default(0), // The ask the last publication answered, 0 for none.
    availableAt: timestamp("available_at", { withTimezone: true, mode: 'date' }).notNull(), // When a runner may take its next slice: an ask, a slice's end, a failure's pause.
    attempts: integer("attempts").notNull().default(0), // The slices that failed in a row, 0 since its last slice that did not.
    lastFailure: holds('closed', text("last_failure")), // The code its last failed slice ended by (IDENTITY_STEP_FAILURES), none since.
    leaseId: uuid("lease_id"), // The lease of the runner whose slice is in flight: a slice whose lease was taken over writes nothing.
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'date' }), // When it ends: past it another runner takes the step.
    readingTicket: bigint("reading_ticket", { mode: 'number' }), // A step resumed: the greatest receipt ticket of the documents its first slice read, which its next slices read alone; null otherwise.
    readingDocuments: holds('digest', text("reading_documents")), // With it, the SHA-256 of those documents at their versions, 64 lowercase hex: a next slice that reads others reads every document present.
    deletionAsk: bigint("deletion_ask", { mode: 'number' }), // The ask a document's or a Space's deletion made last, until the generations from before the publication that served it are gone (identityGenerations.ts, retireGenerations); none where none is owed.
    deletions: bigint("deletions", { mode: 'number' }).notNull().default(0), // The deletions of the project's texts, counted: each that takes a key of them or an administrator's text, as it takes it (stepAsks.ts), a document's and a Space's last step by their asks; one past a kept canonical's check owes it another (erasureMaterial.ts, checkKept).
    keptChecked: bigint("kept_checked", { mode: 'number' }).default(0), // The deletions counted at the last complete check of the canonicals the project keeps, or at a keep since, the fewer; 0 before any check, none where its last check found none kept: fewer than `deletions` owes a check (erasureMaterial.ts, owedKeptCheck).
    keptAttempts: integer("kept_attempts").notNull().default(0), // The checks of its kept canonicals that failed in a row, 0 since one did not.
    keptAvailableAt: timestamp("kept_available_at", { withTimezone: true, mode: 'date' }), // When its check may be taken again after one failed: its pause, doubling at each failure in a row; none otherwise.
    keptOwed: boolean("kept_owed").notNull().generatedAlwaysAs(sql`coalesce(kept_checked < deletions, false)`), // Whether it owes that check, computed of the row: a column of its own, whose statistics tell the planner how few projects owe one.
    retireDueAt: timestamp("retire_due_at", { withTimezone: true, mode: 'date' }), // When its day's batch (core.retiring_identities) falls due: a period after the deletion that began it; none once a pass found it empty.
    retireAttempts: integer("retire_attempts").notNull().default(0), // The batches that failed in a row, 0 since one did not.
    retireAvailableAt: timestamp("retire_available_at", { withTimezone: true, mode: 'date' }), // When a batch that failed may be taken again: its pause, doubling at each failure in a row; none otherwise.
}, (t) => [
    primaryKey({ name: "identity_steps_pk", columns: [t.projectId] }),
    foreignKey({ name: "identity_steps_project_fk", columns: [t.projectId], foreignColumns: [projects.projectId] }).onDelete('cascade'), // A project's erasure takes its step.
    index("identity_steps_due_idx").on(t.availableAt).where(sql`requested > served`), // The claim's: the steps asked and not served, oldest first.
    index("identity_steps_retiring_idx").on(t.projectId).where(sql`deletion_ask IS NOT NULL`), // The projects whose generations from before a deletion are still kept: the runner's look at each pass's end.
    index("identity_steps_kept_owed_idx").on(t.projectId).where(sql`kept_owed`), // The projects owed a check of the canonicals they keep, in their order: the deletions' runner's read of what is due and its walk.
    index("identity_steps_retiring_due_idx").on(t.retireDueAt).where(sql`retire_due_at IS NOT NULL`), // The projects whose batch of identities waits, by when it falls due: the deletions' runner's read and its walk.
    check("identity_steps_counts_chk", sql`served >= 0 AND requested >= served`), // An ask served is an ask made.
    check("identity_steps_attempts_chk", sql`attempts >= 0`), // Counted from 0.
    check("identity_steps_deletion_chk", sql`deletion_ask IS NULL OR deletion_ask BETWEEN 1 AND requested`), // An ask made.
    check("identity_steps_deletions_chk", sql`deletions >= 0`), // A count.
    check("identity_steps_kept_chk", sql`(kept_checked IS NULL OR kept_checked >= 0) AND kept_attempts >= 0`), // Counts.
    check("identity_steps_retiring_chk", sql`retire_attempts >= 0`), // Its batch's failures, counted from 0.
    check("identity_steps_failure_chk", sql.raw(`last_failure IS NULL OR last_failure IN ${list(IDENTITY_STEP_FAILURES)}`)), // IDENTITY_STEP_FAILURES, written from it.
    check("identity_steps_lease_chk", sql`(lease_id IS NULL) = (lease_expires_at IS NULL)`), // A lease has its end.
    check("identity_steps_reading_chk", sql`(reading_ticket IS NULL) = (reading_documents IS NULL) AND (reading_documents IS NULL OR reading_documents ~ '^[0-9a-f]{64}$')`), // A read kept whole.
]);

/**
 * A project's day's batch, a row a candidate: an identity a deletion left with none of the rows it took, which the deletions' runner tests at
 * the batch's day, kept on the project's row of the queue, and retires where no row of the project holds it (identityRetirement.ts).
 */
export const retiringIdentities = core.table("retiring_identities", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to the project's row of the queue ON DELETE CASCADE, which keeps the batch's day.
    identityId: holds('person', text("identity_id")).notNull(), // The candidate, an identity's id.
    addition: bigint("addition", { mode: 'number' }).notNull(), // The transaction that added it last, by its id, which no other repeats: the batch lets it go at the one it read alone.
}, (t) => [
    primaryKey({ name: "retiring_identities_pk", columns: [t.projectId, t.identityId] }), // The batch read and let go a page at a time, in its ids' order.
    foreignKey({ name: "retiring_identities_step_fk", columns: [t.projectId], foreignColumns: [identitySteps.projectId] }).onDelete('cascade'), // A project's erasure takes them with its row.
    check("retiring_identities_identity_chk", sql`identity_id ~ '^[0-9a-f]{16}$'`), // 8 bytes in lowercase hex, as the registry's key.
    check("retiring_identities_addition_chk", sql`addition >= 1`), // A transaction's id.
]);

/** The judgments' cache: a reading's score under the key of the runtime's fingerprint, the instruction and the user text, with its pair and provenance. */
export const identityJudgments = core.table("identity_judgments", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    key: holds('person', text("key")).notNull(), // The row's key, an HMAC under the masker's K_judge, 64 lowercase hex: all the core can find a row by.
    sealed: holds('sealed', bytea("sealed")).notNull(), // The row's content under the masker's K_archive, opaque to the core; its length says the class of its size alone (sealedShape).
}, (t) => [
    primaryKey({ name: "identity_judgments_pk", columns: [t.projectId, t.key] }),
    foreignKey({ name: "identity_judgments_project_fk", columns: [t.projectId], foreignColumns: [projects.projectId] }).onDelete('cascade'), // A project's erasure takes its rows.
    check("identity_judgments_key_chk", sql`key ~ '^[0-9a-f]{64}$'`), // An HMAC-SHA256 in hex.
    check("identity_judgments_sealed_chk", sealedShape('sealed')), // A version, a nonce, padded content, a tag.
]);

/** The proposals' cache: the pairs a page's proposal named, under the key of the fingerprint, the instruction, the page's text and its names' ids in order, never its reply. */
export const identityProposals = core.table("identity_proposals", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    key: holds('person', text("key")).notNull(), // The row's key, an HMAC under the masker's K_judge, 64 lowercase hex: all the core can find a row by.
    sealed: holds('sealed', bytea("sealed")).notNull(), // The row's content under the masker's K_archive, opaque to the core; its length says the class of its size alone (sealedShape).
}, (t) => [
    primaryKey({ name: "identity_proposals_pk", columns: [t.projectId, t.key] }),
    foreignKey({ name: "identity_proposals_project_fk", columns: [t.projectId], foreignColumns: [projects.projectId] }).onDelete('cascade'), // A project's erasure takes its rows.
    check("identity_proposals_key_chk", sql`key ~ '^[0-9a-f]{64}$'`), // An HMAC-SHA256 in hex.
    check("identity_proposals_sealed_chk", sealedShape('sealed')), // A version, a nonce, padded content, a tag.
]);

/** The candidates' key index: each node's equality keys, HMACs of its words and letters, under the key of its id. */
export const identityKeys = core.table("identity_keys", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    key: holds('person', text("key")).notNull(), // The row's key, an HMAC under the masker's K_judge, 64 lowercase hex: all the core can find a row by.
    sealed: holds('sealed', bytea("sealed")).notNull(), // The row's content under the masker's K_archive, opaque to the core; its length says the class of its size alone (sealedShape).
}, (t) => [
    primaryKey({ name: "identity_keys_pk", columns: [t.projectId, t.key] }),
    foreignKey({ name: "identity_keys_project_fk", columns: [t.projectId], foreignColumns: [projects.projectId] }).onDelete('cascade'), // A project's erasure takes its rows.
    check("identity_keys_key_chk", sql`key ~ '^[0-9a-f]{64}$'`), // An HMAC-SHA256 in hex.
    check("identity_keys_sealed_chk", sealedShape('sealed')), // A version, a nonce, padded content, a tag.
]);
