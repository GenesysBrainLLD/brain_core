// deletion-audits -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// its rendering. The line of a deletion -- a document's, a Space's or a project's, an administrator's, a project's the account service told
// gone, another's conversation or turn an administrator takes, or an end user's, her app's key's --: who asked it, what kind and when, never
// what it named nor its content, kept the audit's year. No key ties it to its project, so that the project's deletion leaves it to the worker's sweep at its term
// (repositories/auditSweep.ts); its incarnation tells it from a project made anew under the same id.

import { sql } from 'drizzle-orm';
import { check, index, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { ACTOR_KINDS, actorKindIn, holds, notBlank } from './columns.ts';
import { KEY_ID } from './identity-access.ts';
import { core } from './schemas.ts';

/** What a deletion's line says it took, by kind alone: a document, a Space, a project, an app's end user, another's conversation or turn. */
export const DELETION_KINDS = ['document', 'space', 'project', 'end_user', 'conversation', 'message'] as const;

/** The lines of the deletions asked: who, which kind, when; append-only. */
export const deletionAudits = core.table("deletion_audits", {
    id: uuid("id").notNull().default(sql`gen_random_uuid()`).primaryKey(), // PK, opaque.
    projectRef: holds('id', text("project_ref")).notNull(), // The project's id, by reference: no key, so that its deletion leaves the line to its term.
    projectIncarnationId: uuid("project_incarnation_id").notNull(), // The project's incarnation the line was written under: a project made anew under the same id has none of its lines.
    actorKind: holds('closed', text("actor_kind")).notNull(), // Who asked it, by kind: 'subject', an administrator's session; 'api_key', the key of an end user's app; 'system', the account service (accountStandings.ts).
    actorId: holds('person', text("actor_id")).notNull(), // The administrator's subject, or the key's lineage.
    kind: holds('closed', text("kind")).notNull(), // What it took, of DELETION_KINDS: never which one, nor anything of it.
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When, on the database's clock: the deletion's statement's.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now() + interval '365 days'`), // Its term, the audit's year (audit_logs).
}, (t) => [
    index("deletion_audits_expires_at_idx").on(t.expiresAt), // The sweep's read, the lines past their term the oldest first: a range of it (repositories/auditSweep.ts).
    check("deletion_audits_actor_kind_chk", actorKindIn('actor_kind', ACTOR_KINDS)), // An administrator's session, an app's key, or the account service, through its port alone: no operator deletes through a route.
    check("deletion_audits_actor_id_chk", sql`${notBlank('actor_id')} AND (actor_kind <> 'api_key' OR actor_id ~ ${sql.raw(`'^${KEY_ID}$'`)})`), // An actor named, not blank by trim()'s class, a key by its id's form.
    check("deletion_audits_actor_of_kind_chk", sql`(actor_kind = 'api_key') = (kind = 'end_user') AND (actor_kind <> 'system' OR kind = 'project')`), // A key deletes an end user and nothing else, and no one else does; the account service a project alone.
    check("deletion_audits_kind_chk", sql.raw(`kind IN (${DELETION_KINDS.map((kind) => `'${kind}'`).join(',')})`)), // DELETION_KINDS, written from it.
    check("deletion_audits_expiry_chk", sql`expires_at > occurred_at`), // A term after the act.
]);
