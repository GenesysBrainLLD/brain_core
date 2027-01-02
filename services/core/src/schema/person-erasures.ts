// person-erasures -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// its rendering. The record of a person's erasure, which an administrator confirms (services/core/src/repositories/personErasures.ts) and
// the erasure's runner takes step by step, each step run again until the record says it is done; the record names her until its last
// step, which leaves only what names nothing of her.

import { sql } from 'drizzle-orm';
import { bigint, check, foreignKey, index, integer, jsonb, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { holds, notBlank } from './columns.ts';
import { projects } from './core-hierarchy.ts';
import { core } from './schemas.ts';

/** The most ids one erasure confirms: what the masker's erasure calls take (packages/masker-wire, MAX_ERASURE_IDENTITIES), held equal by personErasures.test.ts. */
export const PERSON_ERASURE_IDENTITIES_MOST = 257;

/** The steps of a person's erasure, the last of which ends its record: how many a record has done, from 0. */
export const PERSON_ERASURE_STEPS = 9;

/** The steps of them that reach her by her identities, the first ones: an erasure by her account alone starts past them, and one by her identities alone passes the next, her account's. */
export const PERSON_ERASURE_IDENTITY_STEPS = 5;

/**
 * The codes an attempt of a step fails by, the last one kept on its record: a statement's, the masker's, a name of hers with no sealed
 * canonical left, a lease lost, the upkeep of its Spaces not served yet, the requests her account began before its closing not ended yet.
 */
export const PERSON_ERASURE_FAILURES = ['statement', 'masker_unavailable', 'masker_refused', 'handles_missing', 'rows_meanwhile', 'lease_lost', 'upkeep_pending', 'requests_in_flight',
    'unknown'] as const;

const list = (values: readonly string[]) => `(${values.map((v) => `'${v}'`).join(',')})`;

export const personErasures = core.table("person_erasures", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    erasureId: holds('id', text("erasure_id")).notNull(), // 'era_' and 32 lowercase hex, minted at the confirmation: no person in it.
    generation: bigint("generation", { mode: 'number' }).notNull(), // The generation of the classes that showed the ids, 0 for none published.
    identity: holds('person', text("identity")), // The identity the proposal was asked of, hers: until the record ends; none for an erasure by her account alone.
    identities: holds('person', jsonb("identities")), // The ids confirmed, ascending, each once, the erasure's whole list: until the record ends; with the identity or not at all.
    account: holds('account', text("account")), // Her account, the subject whose writings it takes (services/core/src/repositories/writerRows.ts): until the record ends; none for an erasure by her identities alone.
    accountClosedAt: timestamp("account_closed_at", { withTimezone: true, mode: 'date' }), // When her account's step first ran: what she writes is taken for good once every request begun before it has ended.
    accountEpoch: bigint("account_epoch", { mode: 'number' }), // The logout epoch that closing raised, which her account's step deletes while it is the last; none where a live project gives her a right.
    accountDocuments: integer("account_documents").notNull().default(0), // The documents her account's step deleted, a count.
    handles: holds('person', jsonb("handles")), // Her tags, the erasure keys of her names left in clear and their pieces' keys, as the masker confirmed them: from its first step to its end.
    report: holds('person', jsonb("report")), // What the stores' erasure did, its report kept for the steps after it, and for that step run again: from its second step to its end.
    progress: holds('id', jsonb("progress")), // Where the step in hand stands, which an attempt after it goes on from: in its reading of the project's texts, the key of the last row read (erasureReading.ts); or how many of its report's writes are sealed again.
    found: holds('id', jsonb("found")), // Where that reading found a name of hers no key says, which her rows' erasure then takes: ids of documents, messages and jobs; none once it took them.
    outcome: holds('count', jsonb("outcome")), // What the erasure came to, in counts, nothing that names her: once it ended.
    recipients: holds('count', jsonb("recipients")), // The destinations a release showed her names to, each with the day and how many releases: read by her identities' step before it writes her tags [REDACTED] in the release's lines, none before it; kept past the record's end, naming no one.
    step: smallint("step").notNull().default(0), // The steps it has done, in their order (services/core/src/repositories/erasureInventory.ts, ERASURE_STEPS).
    confirmedBy: holds('account', text("confirmed_by")).notNull(), // The administrator who confirmed it, a subject: no FK, so that what they said outlives them.
    confirmedAt: timestamp("confirmed_at", { withTimezone: true, mode: 'date' }).notNull(), // When, the operation's instant.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the confirmation's Idempotency-Key: with its administrator, the operation it named.
    requestFingerprint: holds('person', text("request_fingerprint")), // Whether a request naming the operation again is the same request: a digest of her ids, until the record ends.
    availableAt: timestamp("available_at", { withTimezone: true, mode: 'date' }).notNull(), // When a runner may take it: its confirmation, or a failed attempt's pause after it.
    attempts: integer("attempts").notNull().default(0), // The attempts a runner took it for, each counted when it takes it.
    lastFailure: holds('closed', text("last_failure")), // The code its last failed attempt ended by (PERSON_ERASURE_FAILURES), none since its last success.
    leaseId: uuid("lease_id"), // The lease of the runner that holds it, which each step's record names: a runner whose lease was taken over writes nothing.
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'date' }), // When the lease ends: past it another runner takes it, its attempt counted.
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'date' }), // When its last step was done.
}, (t) => [
    primaryKey({ name: "person_erasures_pk", columns: [t.projectId, t.erasureId] }),
    foreignKey({
        name: "person_erasures_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes the records of its persons'.
    uniqueIndex("person_erasures_operation_uq").on(t.projectId, t.confirmedBy, t.idempotencyKeyDigest), // The operation a confirmation names, asked again.
    index("person_erasures_pending_idx").on(t.projectId, t.confirmedAt, t.erasureId).where(sql`finished_at IS NULL`), // The runner's claim: each project's oldest erasure not ended.
    check("person_erasures_erasure_id_chk", sql`erasure_id ~ '^era_[a-f0-9]{32}$'`), // The route's form.
    check("person_erasures_generation_chk", sql`generation >= 0`), // A generation's number, 0 for none.
    check("person_erasures_step_chk", sql.raw(`step BETWEEN 0 AND ${PERSON_ERASURE_STEPS}`)), // PERSON_ERASURE_STEPS, written from it.
    check("person_erasures_ended_chk", sql.raw(`(step = ${PERSON_ERASURE_STEPS}) = (finished_at IS NOT NULL) AND (finished_at IS NULL) = (outcome IS NULL)
        AND (finished_at IS NULL) = (identity IS NOT NULL OR account IS NOT NULL) AND (identity IS NULL) = (identities IS NULL) AND (finished_at IS NULL) = (request_fingerprint IS NOT NULL)
        AND (handles IS NULL OR (step >= 1 AND finished_at IS NULL)) AND (report IS NULL OR (step >= 1 AND finished_at IS NULL))
        AND (finished_at IS NULL OR (progress IS NULL AND found IS NULL))`)), // Ended, it names nothing of her.
    check("person_erasures_account_chk", sql.raw(`(finished_at IS NOT NULL OR identity IS NOT NULL OR step >= ${PERSON_ERASURE_IDENTITY_STEPS}) AND (account IS NOT NULL OR account_closed_at IS NULL)
        AND (account_closed_at IS NOT NULL OR account_epoch IS NULL) AND (account_epoch IS NULL OR account_epoch >= 1) AND account_documents >= 0`)), // By her account alone, past PERSON_ERASURE_IDENTITY_STEPS; its closing and the epoch that raised, its account's.
    check("person_erasures_account_subject_chk", notBlank('account')), // The identity port's own rule for a subject, as project_admins' subject holds it.
    check("person_erasures_identities_chk", sql.raw(`identities IS NULL OR (pg_catalog.jsonb_typeof(identities) = 'array' AND pg_catalog.jsonb_array_length(identities) BETWEEN 1 AND ${PERSON_ERASURE_IDENTITIES_MOST})`)), // PERSON_ERASURE_IDENTITIES_MOST, written from it.
    check("person_erasures_failure_chk", sql.raw(`last_failure IS NULL OR last_failure IN ${list(PERSON_ERASURE_FAILURES)}`)), // PERSON_ERASURE_FAILURES, written from it.
    check("person_erasures_lease_chk", sql`(lease_id IS NULL) = (lease_expires_at IS NULL) AND attempts >= 0`), // A lease and its end together.
    check("person_erasures_recipients_chk", sql`recipients IS NULL OR pg_catalog.jsonb_typeof(recipients) = 'array'`), // A list, of none where no release showed her.
    check("person_erasures_digests_chk", sql`idempotency_key_digest ~ '^[0-9a-f]{64}$' AND (request_fingerprint IS NULL OR request_fingerprint ~ '^[0-9a-f]{64}$')`), // Two SHA-256s, the request's until the record ends.
]);
