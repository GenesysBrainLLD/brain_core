// person-requests -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// its rendering. What a person asks of the project's administrators about herself -- her erasure, by one of her identities or by her
// account, or a veto between two identities --, kept with who asked and when until an administrator closes it, done or refused. It erases,
// links or splits nothing itself: an administrator acts with the operations that do. What names her is cleared, the request and its state
// kept: at her erasure its ids of hers and the digest that names them (repositories/identityClasses.ts, eraseIdentities); at her account's,
// or at an end user's deletion, who asked and the digest (repositories/writerRows.ts).

import { sql } from 'drizzle-orm';
import { check, foreignKey, index, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { holds } from './columns.ts';
import { ownerChecks, projects } from './core-hierarchy.ts';
import { core } from './schemas.ts';

/** What a person asks: her erasure, naming one of her identities; a veto between two; or the erasure of what she wrote, by her account, which she is. */
export const PERSON_REQUEST_KINDS = ['erasure', 'veto', 'account'] as const;

/** A request's state: open until an administrator closes it, done or refused. */
export const PERSON_REQUEST_STATES = ['open', 'done', 'refused'] as const;

const list = (values: readonly string[]) => `(${values.map((v) => `'${v}'`).join(',')})`;
const IDENTITY = '^[0-9a-f]{16}$';

export const personRequests = core.table("person_requests", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    requestId: holds('id', text("request_id")).notNull(), // 'req_' and 24 lowercase hex, minted at its asking: no person in it.
    kind: holds('closed', text("kind")).notNull(), // PERSON_REQUEST_KINDS: her erasure by an identity, a veto between two, or her erasure by her account.
    identity: holds('person', text("identity")), // The identity it names, a veto's smaller one: until her erasure takes it; none for her account's, whose account is who asked.
    other: holds('person', text("other")), // A veto's other identity, the larger: until her erasure takes it; none for an erasure.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // Who asked, as a namespace: 'subject', a member's session; 'app_end_user', an end user through her app's key.
    ownerId: holds('person', text("owner_id")), // The member's subject, or the app's id, a '/' and the end user's: who reads the request's state. Until her account's erasure, or an end user's deletion, takes it.
    askedDigest: holds('person', text("asked_digest")), // The SHA-256 of who asked, the kind and the identities: the same request asked again is this one. Until an erasure, or an end user's deletion, takes what it names.
    askedAt: timestamp("asked_at", { withTimezone: true, mode: 'date' }).notNull(), // When it was asked, the request's instant.
    state: holds('closed', text("state")).notNull().default("open"), // PERSON_REQUEST_STATES.
    closedBy: holds('person', text("closed_by")), // The administrator who closed it, a subject: no FK, so that what they said outlives them.
    closedAt: timestamp("closed_at", { withTimezone: true, mode: 'date' }), // When it was closed.
}, (t) => [
    primaryKey({ name: "person_requests_pk", columns: [t.projectId, t.requestId] }),
    foreignKey({
        name: "person_requests_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's deletion takes its persons' requests.
    uniqueIndex("person_requests_asked_uq").on(t.projectId, t.askedDigest), // The same request asked again finds this one; a digest cleared, no more.
    index("person_requests_open_idx").on(t.projectId, t.askedAt, t.requestId).where(sql`state = 'open'`), // The administrators' list: each project's open requests, oldest first.
    index("person_requests_writer_idx").on(t.projectId, t.ownerKind, t.ownerId), // Who asked, whatever the state: what is left of her (repositories/writerRows.ts, writerLeft), read before each part of her account's erasure and of an end user's deletion, and the part that clears her: no other index leads by who asked.
    ...ownerChecks("person_requests"),
    check("person_requests_owner_chk", sql`owner_kind <> 'app'`), // A person asks, a member or an end user; an app itself never does.
    check("person_requests_request_id_chk", sql`request_id ~ '^req_[a-f0-9]{24}$'`), // The route's form.
    check("person_requests_kind_chk", sql.raw(`kind IN ${list(PERSON_REQUEST_KINDS)} AND (kind = 'veto' OR other IS NULL) AND (kind <> 'account' OR identity IS NULL)`)), // PERSON_REQUEST_KINDS, written from it; an erasure names one, an account's none.
    check("person_requests_identities_chk", sql.raw(`(identity IS NULL OR identity ~ '${IDENTITY}') AND (other IS NULL OR other ~ '${IDENTITY}') AND (identity IS NULL OR other IS NULL OR identity < other)`)), // Identities' ids, a pair the smaller first.
    check("person_requests_asked_chk", sql`asked_digest IS NULL OR (asked_digest ~ '^[0-9a-f]{64}$' AND owner_id IS NOT NULL)`), // A SHA-256, in lowercase hex, of who asked while the row names them.
    check("person_requests_state_chk", sql.raw(`state IN ${list(PERSON_REQUEST_STATES)} AND (state = 'open') = (closed_by IS NULL) AND (closed_by IS NULL) = (closed_at IS NULL) AND (closed_at IS NULL OR closed_at >= asked_at)`)), // Closed, by an administrator, never before it was asked.
]);
