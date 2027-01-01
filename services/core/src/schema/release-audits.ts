// release-audits -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// its rendering. The line of a release, one each time a request's marked names are shown a model in clear -- who it was served to, when,
// which tags, toward which destination, never a value --, kept to its term, the later of the audit's year and the destination's days with
// an access request's time. No key ties it to its project, so that the project's deletion leaves it to the worker's sweep at its term
// (repositories/auditSweep.ts); its incarnation tells it from a project made anew under the same id. A person's erasure writes her tags
// in it [REDACTED], the line kept (repositories/identityClasses.ts, eraseIdentities).

import { sql } from 'drizzle-orm';
import { check, index, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { actorKindIn, elementsMatch, holds, NAME_TYPES, notBlank, REDACTED_PLACEHOLDER, type ElementGrammar } from './columns.ts';
import { KEY_ID } from './identity-access.ts';
import { listCheck } from './lists.ts';
import { core } from './schemas.ts';

/** The most tags one release shows: a marked name's of each of the three types (packages/masker-wire, RELEASED_TAGS_MOST; releaseAuditColumns.test.ts). */
export const RELEASE_TAGS_MOST = 24;

/**
 * A destination's name as its settings declare it (packages/masker-wire, RELEASE_DESTINATION), written here where the DDL's emission
 * reads its text -- the schema imports no module out of its directory (tools/ddl/escapes.ts) -- and held equal to the wire's by
 * releaseAuditColumns.test.ts. release_audits_destination_chk is written from it.
 */
export const RELEASE_DESTINATION_FORMAT = '^[a-z][a-z0-9._-]{0,63}$';

/**
 * A tag a release's line holds: a name's, of NAME_TYPES, or the placeholder a person's erasure writes once in the place of hers. One group
 * of alternatives, the form in which tools/db/lists.sql reads a pattern handed to core.all_match; from the placeholder's length to the longest tag's.
 */
export const RELEASE_AUDIT_TAG: ElementGrammar = {
    pattern: `^\\[(${[...NAME_TYPES.map((type) => `${type}_[0-9a-f]{16}`), REDACTED_PLACEHOLDER.slice(1, -1)].join('|')})\\]$`,
    lengths: `[${REDACTED_PLACEHOLDER.length},${Math.max(...NAME_TYPES.map((type) => `[${type}_${'0'.repeat(16)}]`.length))}]`,
};

/** The lines of the releases: whom a request's marked names were shown a model for, when, which tags, toward which destination; append-only but for an erasure's placeholder. */
export const releaseAudits = core.table("release_audits", {
    id: uuid("id").notNull().default(sql`gen_random_uuid()`).primaryKey(), // PK, opaque: what the statement that writes it hands back.
    projectRef: holds('id', text("project_ref")).notNull(), // The project's id, by reference: no key, so that its deletion leaves the line to its term.
    projectIncarnationId: uuid("project_incarnation_id").notNull(), // The project's incarnation the line was written under: a project made anew under the same id has none of its lines.
    actorKind: holds('closed', text("actor_kind")).notNull(), // Who it was served to, by kind: 'subject', a session's or the edge's; 'api_key', a key's. Never the operator.
    actorId: holds('account', text("actor_id")).notNull(), // The subject, or the key's lineage, as the request's served_in_clear line names it.
    releasedTo: holds('person', text("released_to")).notNull(), // Where the clear went, by credential, the request's served_in_clear line's target path.
    tags: holds('person', text("tags").array()).notNull(), // The tags of the names shown, each once (RELEASE_AUDIT_TAG), never a value.
    destination: holds('closed', text("destination")).notNull(), // The destination's name (RELEASE_DESTINATION_FORMAT).
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When, on the database's clock: its statement's, before the names are shown.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(), // Its term, which its writer states (repositories/releaseAudits.ts): no default.
}, (t) => [
    index("release_audits_expires_at_idx").on(t.expiresAt), // The sweep's read, the lines past their term the oldest first: a range of it (repositories/auditSweep.ts).
    index("release_audits_project_ref_idx").on(t.projectRef), // A person's erasure's read, her project's lines (repositories/identityClasses.ts).
    check("release_audits_actor_kind_chk", actorKindIn('actor_kind', ['subject', 'api_key'])), // A request's recipient, a subject or a key.
    check("release_audits_actor_id_chk", sql`${notBlank('actor_id')} AND (actor_kind <> 'api_key' OR actor_id ~ ${sql.raw(`'^${KEY_ID}$'`)})`), // An actor named, not blank by trim()'s class, a key by its id's format.
    listCheck(t.tags),
    check("release_audits_tags_chk", sql`pg_catalog.cardinality(tags) BETWEEN 1 AND ${sql.raw(String(RELEASE_TAGS_MOST))} AND core.all_distinct(tags) AND ${elementsMatch('tags', RELEASE_AUDIT_TAG)}`), // 1 to RELEASE_TAGS_MOST, each once, each of RELEASE_AUDIT_TAG.
    check("release_audits_destination_chk", sql.raw(`destination ~ '${RELEASE_DESTINATION_FORMAT}'`)), // RELEASE_DESTINATION_FORMAT, written from it.
    check("release_audits_expiry_chk", sql`expires_at > occurred_at`), // A term after the act.
]);
