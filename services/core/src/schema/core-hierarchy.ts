// core-hierarchy — part of the schema, which is the source.
// Edit the tables here, then run ./tools/emit-ddl: services/core/db/ddl.sql is their
// rendering, and gate 15 refuses a DDL that is not.

import { bigint, boolean, check, date, foreignKey, index, integer, jsonb, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import {
    CONVERSATION_ACTOR_KINDS, CONVERSATION_ID_FORMAT, EMBEDDING_DIMENSIONS, KEY_ID, actorKindIn, notBlank, EMBEDDING_OPS, ERASURE_KEY, IDENTITY_ID, IDENTITY_TAG, IDENTITY_TAG_ANYWHERE, NAME_TAG, NAMESPACE, NOT_IN_A_WORD, PGVECTOR_SCHEMA, PIECE_KEY, TIER3_TAG,
    TYPE_REFUSALS, VERSION_ID, atLeastUnits, daterange, elementsMatch, erasableLength, erasableOctets, holds, int4range, matchesGrammar, vector,
    withoutPlaceholder, type ElementGrammar,
} from './columns.ts';
import { listCheck } from './lists.ts';
import { SWITCHABLE_CATEGORIES } from '../../../../packages/masker-wire/src/profile.ts';
import { core } from './schemas.ts';

/**
 * The kinds of a row's owner, the kernel's NAMESPACE_KINDS (packages/kernel-authorization/src/memoryRead.ts), written here
 * where the DDL's emission reads its text: ownerColumns.test.ts holds the two equal, and APP_ID beside the kernel's
 * APP_ID_FORMAT.
 */
export const OWNER_KINDS = ['subject', 'app', 'app_end_user'] as const;

/** An app's id, unanchored: 'app_' and 24 lowercase hex, which holds no '/'. */
export const APP_ID = 'app_[a-f0-9]{24}';

/**
 * Who a write says spoke, and what it is: the wire's SPEAKERS and SOURCES (packages/masker-wire), written here where the DDL's emission reads
 * its text, held equal by ownerColumns.test.ts.
 */
export const DOCUMENT_SPEAKERS = ['person', 'agent'] as const;
export const DOCUMENT_SOURCES = ['document', 'said'] as const;

/** Why a write replaces a memory: the wire's REPLACES_BECAUSE (packages/masker-wire), written here as the two above, held equal by ownerColumns.test.ts. */
export const REPLACEMENT_REASONS = ['changed', 'wrong'] as const;

/** The speaker's zone's bounds, in minutes east of UTC: the wire's ZONE_LEAST and ZONE_MOST (packages/masker-wire), held equal by ownerColumns.test.ts. */
export const DOCUMENT_ZONES = [-720, 840] as const;

/** A zone column's CHECK: none, or a zone within DOCUMENT_ZONES. */
export const zoneWithin = (column: string): string => `(${column} IS NULL OR ${column} BETWEEN ${DOCUMENT_ZONES[0]} AND ${DOCUMENT_ZONES[1]})`;

/** A document's row a statement said attests: a memory written as said that is no copy, its day its speaker's, the one row a zone is kept on. */
const SAID_ATTESTED = "source = 'said' AND source_doc ~ '^mem_' AND NOT copied";

/** What a record asserts, as its stage marks it: a fact as it stands, a change, an end, a correction, a proposal not yet decided. */
export const RECORD_ASSERTS = ['states', 'changes', 'ends', 'corrects', 'proposes'] as const;

/** A list as a CHECK's IN names it. */
const quoted = (list: readonly string[]): string => `(${list.map((item) => `'${item}'`).join(',')})`;

/**
 * A row's owner, held to the kernel's namespace: its kind one of OWNER_KINDS, written from it; an app's id of the app's
 * format; an end user's the app's id, a '/' and an id that is not empty, as a key's first statement composes it from her row.
 * A subject's id is the provider's string, with no grammar of ours.
 */
export function ownerChecks(table: string) {
    return [
        check(`${table}_owner_kind_chk`, sql.raw(`owner_kind IN (${OWNER_KINDS.map((kind) => `'${kind}'`).join(',')})`)), // OWNER_KINDS, written from it.
        check(`${table}_owner_id_format_chk`, sql.raw(`(owner_kind <> 'app' OR owner_id ~ '^${APP_ID}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^${APP_ID}/.')`)), // An app's id, or an app's id and its end user's, as a key's first statement composes them.
    ];
}
/**
 * A project's id, the authority's grammar (packages/masker-wire, PROJECT_ID, the copy the core's minting, the masker's and the surface
 * read), written here where the DDL's emission reads its text -- services/core/src/schema/emit.ts reads no module outside this
 * directory --, and held equal to that one by projectIdColumns.test.ts. projects_project_id_format is written from it.
 */
export const PROJECT_ID_FORMAT = '^[A-Za-z0-9][A-Za-z0-9_-]{0,114}$';

/**
 * The id of the call that generated a derived write's texts, the grammar the masker reads it by (packages/masker-wire,
 * GENERATING_CALL): a letter or a digit, then up to 127 of letters, digits, '.', '_', ':' and '-'. Written here, where the DDL's
 * emission reads its text, and held equal to that one by generatingCallColumns.test.ts; tier3_namespaces_provenance_chk is written from it.
 */
export const GENERATING_CALL_FORMAT = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$';

/**
 * The codes a step of the worker's deletion of a Space or a project is put off by, the last one kept on the row it deletes (deletions.ts):
 * the upkeep's own (UPKEEP_FAILURES) but for its snapshot's -- a statement past its bound, a lock it takes NOWAIT found held, another --; and
 * the masker's, down or refusing, which keeps the names a Space held last.
 */
export const PURGE_FAILURES = ['statement_bound', 'lock_held', 'statement', 'masker_unavailable', 'masker_refused'] as const;

/** A deletion's put-off, written from PURGE_FAILURES: its count, its code and its instant together, on a row marked deleted alone. */
export const purgeChecks = (table: string) => check(`${table}_purge_chk`, sql.raw(['purge_attempts >= 0 AND (purge_attempts = 0) = (purge_failure IS NULL)',
    '(purge_failure IS NULL) = (purge_available_at IS NULL) AND (purge_attempts = 0 OR deleted_at IS NOT NULL)',
    `(purge_failure IS NULL OR purge_failure IN ${quoted(PURGE_FAILURES)})`].join(' AND ')));

/** A person's account, keyed by the subject the identity provider gives: what an owner, an administrator and a member is. */
export const users = core.table("users", {
    subject: holds('person', text("subject")).notNull().primaryKey(), // PK: the OIDC subject, text and not uuid because the issuer decides its format.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the account's row was written.
});

/**
 * The categories a project's masking profile may switch off, the floor never one of them: the masker-wire's own list, a module of data that
 * imports nothing (packages/masker-wire/src/profile.ts, SWITCHABLE_CATEGORIES), which the CHECK is written from.
 */
export const MASKING_SWITCHABLE: readonly string[] = SWITCHABLE_CATEGORIES;

/**
 * The workspace/tenant root: one row per workspace, carrying its identity fence, its records' switch and its masking profile. Its deletion
 * is final at once, with no restore window: the row's delete takes every row of the project through the keys' cascade, which
 * tools/db/deletes.sql holds of every table.
 */
export const projects = core.table("projects", {
    projectId: holds('id', text("project_id")).notNull().primaryKey(), // PK. text, not uuid: a minted id (prj_<hex>) carried in API keys and paths.
    incarnationId: uuid("incarnation_id").notNull().default(sql`gen_random_uuid()`), // A random UUID per creation attempt, IMMUTABLE. NOT NULL: every creation mints one, and every fence that names a project's incarnation compares against it.
    ownerId: holds('person', text("owner_id")).notNull(), // OIDC subject of the Owner role. Queried == -> btree.
    projectName: holds('written', text("project_name")).notNull(), // Display name, of 3 UTF-16 units at least (projects_project_name_min).
    status: holds('closed', text("status")).notNull().default("active"), // 'active', 'inactive' or 'suspended' (projects_status_enum).
    state: holds('closed', text("state")).notNull().default("active"), // 'active'|'frozen'. Frozen: writes rejected 423, reads open. Nothing in the product sets it.
    recordExtraction: boolean("record_extraction").notNull().default(true), // Whether a document's third stage extracts its records (on by default, a switch of the project's). Off, the stage asks no model and writes no record, its tables' coverage written all the same with every line unrecorded: what is lost is read off each version. Its administrators set it (updateProjectSettings, services/core/src/repositories/projects.ts).
    maskingOff: holds('closed', text("masking_off").array()).notNull().default(sql`'{}'::text[]`), // The categories its masking profile switches off, in MASKING_SWITCHABLE's order, each once: none, every category masked. Its administrators set them (updateProjectSettings), and each masking request reads them in its first statement.
    maskingVersion: integer("masking_version").notNull().default(0), // The masking profile's version, which every masking stamps: 0 where no administrator set one, then one more at each change of masking_off.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the project was created.
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'date' }), // The tombstone, kept for its readers: each read of a live project holds deleted_at IS NULL -- the read and write facts, an administrator's and a key's, discovery, the edge's admission, the worker's claim and commit fence (spaceReadFacts.ts, spaceWriteFacts.ts, administration.ts, apiKeys.ts, discovery.ts, edgeAdmission.ts, ingestJobs.ts) --, and a creation asked again reads it as gone, 422 (creations.ts, readProjectCreation). Its owner's deletion writes it, final at once, no restore clearing it (deletions.ts, deleteProject); the worker deletes its rows DELETION_KEPT_MS after, in steps, its Spaces' then its own and the row last, the creation's key kept in the receipt its creation wrote (creations.ts, keptAt), so that the same key answers 422 as the contract says (packages/surface/src/operations/projects.ts).
    createdBy: holds('person', text("created_by")), // The subject whose creation wrote the row (POST /v1/projects), the actor of its operation: never moved, where the owner may be. No FK, as granted_by has none: provenance outlives the creator. NULL for a row no creation wrote.
    creationKeyDigest: holds('digest', text("creation_key_digest")), // The SHA-256 of the creation's Idempotency-Key, 64 lowercase hex: the operation of created_by, held in the row it made.
    creationFingerprint: holds('digest', text("creation_fingerprint")), // The SHA-256 of the creation's request, 64 lowercase hex: the same operation asked again with another request is refused, 422 idempotency_key_reused.
    purgeAttempts: integer("purge_attempts").notNull().default(0), // The worker's steps of the project's deletion put off in a row, each counted once it failed; 0 again at a step that commits (deletions.ts).
    purgeFailure: holds('closed', text("purge_failure")), // What put its last step off (PURGE_FAILURES); none since a step committed.
    purgeAvailableAt: timestamp("purge_available_at", { withTimezone: true, mode: 'date' }), // When the worker takes its deletion again after that step's pause; none, as soon as it is due.
    purgeOwed: boolean("purge_owed").notNull().default(false), // Whether a step of the project's deletion committed since its upkeep was last asked: set by each step's claim, kept by its commit alone; a put-off asks the upkeep where the claim read it set, and clears it (deletions.ts).
}, (t) => [
    foreignKey({
        name: "projects_owner_fk",
        columns: [t.ownerId],
        foreignColumns: [users.subject],
    }).onDelete('restrict'), // An owner's row is not deleted under its projects: restrict is deliberate.
    uniqueIndex("projects_incarnation_uk").on(t.incarnationId), // A fresh random UUID per creation attempt; the fence ingest jobs compare against must name exactly one row.
    index("projects_created_at_idx").on(t.createdAt), // desc: the projects by their creation, newest first.
    index("projects_owner_id_idx").on(t.ownerId), // ==: an owner's projects.
    index("projects_status_idx").on(t.status), // ==: the projects of a status.
    uniqueIndex("projects_creation_uq").on(t.createdBy, t.creationKeyDigest).where(sql`${t.creationKeyDigest} IS NOT NULL`), // One project for one operation of its creator: two creations under one key, the second waits for the first and finds its row, as ingest_jobs_operation_uq holds a job's. Partial: a row no creation wrote names no operation.
    check("projects_project_id_format", sql.raw(`project_id ~ '${PROJECT_ID_FORMAT}'`)), // PROJECT_ID_FORMAT, written from it: the grammar the core mints in.
    check("projects_creation_chk", sql`(created_by IS NULL) = (creation_key_digest IS NULL) AND (created_by IS NULL) = (creation_fingerprint IS NULL) AND (creation_key_digest IS NULL OR creation_key_digest ~ '^[a-f0-9]{64}$') AND (creation_fingerprint IS NULL OR creation_fingerprint ~ '^[a-f0-9]{64}$')`), // A creation's three together, its two digests SHA-256's in lowercase hex.
    check("projects_project_name_min", atLeastUnits('project_name', 3)), // At least 3, with no trim: every writer keeps the name as given. In UTF-16 units, as the surface counts.
    check("projects_status_enum", sql`status IN ('active','inactive','suspended')`), // A project's three statuses (projects.status).
    check("projects_state_enum", sql`state IN ('active','frozen')`), // A project's two states (projects.state).
    check("projects_masking_off_chk", sql.raw(`masking_off <@ ARRAY[${MASKING_SWITCHABLE.map((c) => `'${c}'`).join(',')}]::text[] AND core.all_distinct(masking_off)`)), // MASKING_SWITCHABLE, written from it: never a category of the floor.
    check("projects_masking_version_chk", sql`masking_version >= 0 AND (masking_version > 0 OR cardinality(masking_off) = 0)`), // A profile none set switches nothing off.
    listCheck(t.maskingOff), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    purgeChecks('projects'), // PURGE_FAILURES, written from it.
]);

/** A Space: the per-workspace isolation unit that owns its records, its documents and the key epoch. */
/** A Space's epoch at its largest: 31 bits, in 4 bytes of every wrap's and ciphertext's associated data. */
export const CLUSTER_EPOCH_MAX = 2_147_483_647;

export const clusters = core.table("clusters", {
    projectId: holds('id', text("project_id")).notNull(), // PK part + FK -> projects, whose delete takes the Space.
    clusterId: holds('id', text("cluster_id")).notNull(), // PK part. text, not uuid: the core mints space_<24hex> (creationRoutes.ts, mintSpaceId), and clusters_cluster_id_format admits other ids too, 'default' among them.
    clusterName: holds('written', text("cluster_name")).notNull(), // Display name.
    description: holds('written', text("description")), // Optional human description.
    state: holds('closed', text("state")).notNull().default("active"), // 'active'|'rekeying'; rekeying rejects memory + registry-blob writes with 409 and leaves reads open.
    currentEpoch: integer("current_epoch").notNull().default(0), // Key epoch for new blobs; bumped on BOTH complete-rekey and abort-rekey so a burned epoch is skipped.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the Space was created.
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'date' }), // The tombstone: the read and write facts, and a copied tag's holders, read a Space that carries it as no Space (spaceReadFacts.ts, spaceWriteFacts.ts, copiedMaterial.ts). A Space's deletion writes it, final at once, no restore clearing it, and the worker deletes the row DELETION_KEPT_MS after (deletions.ts, deleteSpace, purgeDeletedSpace); a project's deletion does not stamp it, the worker deleting its Spaces with it.
    createdBy: holds('person', text("created_by")), // The subject whose creation wrote the row (POST /v1/projects/{projectId}/spaces), the actor of its operation. No FK, as granted_by has none. NULL for a row no creation wrote.
    creationKeyDigest: holds('digest', text("creation_key_digest")), // The SHA-256 of the creation's Idempotency-Key, 64 lowercase hex: the operation of created_by, held in the row it made.
    creationFingerprint: holds('digest', text("creation_fingerprint")), // The SHA-256 of the creation's request, its project among it, 64 lowercase hex.
    purgeAttempts: integer("purge_attempts").notNull().default(0), // The worker's steps of the Space's deletion put off in a row, each counted once it failed; 0 again at a step that commits (deletions.ts). A project's deletion counts its own on the project's row.
    purgeFailure: holds('closed', text("purge_failure")), // What put its last step off (PURGE_FAILURES); none since a step committed.
    purgeAvailableAt: timestamp("purge_available_at", { withTimezone: true, mode: 'date' }), // When the worker takes its deletion again after that step's pause; none, as soon as it is due.
    purgeOwed: boolean("purge_owed").notNull().default(false), // Whether a step of the Space's deletion committed since its upkeep was last asked: set by each step's claim, kept by its commit alone; a put-off asks the upkeep where the claim read it set, and clears it (deletions.ts). A project's deletion keeps its own on the project's row.
}, (t) => [
    primaryKey({ name: "clusters_pk", columns: [t.projectId, t.clusterId] }),
    foreignKey({
        name: "clusters_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's delete takes its Spaces, and their rows with them.
    index("clusters_project_id_idx").on(t.projectId), //  — foreign key clusters_project_fk -> projects; Postgres does not index a FK automatically
    index("clusters_deleted_idx").on(t.projectId).where(sql`${t.deletedAt} IS NOT NULL`), // A project's Spaces its deletions marked, until the worker deletes them: what a list of its identities reads as none (identityList.ts, gone), a read the size of the marks alone.
    uniqueIndex("clusters_creation_uq").on(t.createdBy, t.creationKeyDigest).where(sql`${t.creationKeyDigest} IS NOT NULL`), // One Space for one operation of its creator, whatever its project: an operation is the actor's, and asked for another project it is another request.
    check("clusters_creation_chk", sql`(created_by IS NULL) = (creation_key_digest IS NULL) AND (created_by IS NULL) = (creation_fingerprint IS NULL) AND (creation_key_digest IS NULL OR creation_key_digest ~ '^[a-f0-9]{64}$') AND (creation_fingerprint IS NULL OR creation_fingerprint ~ '^[a-f0-9]{64}$')`), // A creation's three together, as projects_creation_chk.
    check("clusters_cluster_id_format", sql`cluster_id ~ '^[A-Za-z0-9_-]{1,128}$'`), // 1 to 128 of [A-Za-z0-9_-]: admits 'default', a name slug and space_<24hex> alike.
    check("clusters_cluster_name_min", atLeastUnits('cluster_name', 3)), // At least 3, with no trim, in UTF-16 units: every writer is held to it.
    check("clusters_state_enum", sql`state IN ('active','rekeying')`), // A Space's two states (clusters.state).
    check("clusters_current_epoch_range", sql.raw(`current_epoch BETWEEN 0 AND ${CLUSTER_EPOCH_MAX}`)), // CLUSTER_EPOCH_MAX, written from it: 31 bits, 4 bytes of every associated data and blob header.
    purgeChecks('clusters'), // PURGE_FAILURES, written from it.
]);

/**
 * A creation's operation, written with the row it made and kept past it, once the worker has deleted the row with its Space's or its
 * project's deletion: the creator and the digest of the creation's key, so that the key asked again answers 422 and makes nothing again
 * (creations.ts, keptAt).
 */
export const creationReceipts = core.table("creation_receipts", {
    made: holds('closed', text("made")).notNull(), // What the key made: 'project' or 'space', each creation's operation its own.
    createdBy: holds('person', text("created_by")).notNull(), // The subject whose creation made the row, as the row holds it. No FK, as the row's own column has none.
    creationKeyDigest: holds('digest', text("creation_key_digest")).notNull(), // The SHA-256 of the creation's Idempotency-Key, 64 lowercase hex, as the row holds it.
}, (t) => [
    primaryKey({ name: "creation_receipts_pk", columns: [t.made, t.createdBy, t.creationKeyDigest] }), // One receipt an operation, as the row's unique index holds one row.
    check("creation_receipts_made_enum", sql`made IN ('project','space')`), // The two creations a deletion's worker deletes the row of.
    check("creation_receipts_digest_chk", sql`creation_key_digest ~ '^[a-f0-9]{64}$'`), // A key's SHA-256, as the rows hold it.
]);

/**
 * What a type may not hold, anywhere in its text: a tag, read as any bracketed run of capitals with an underscore in it, broader than
 * gbtag's grammar (packages/gbtag/src/grammar.ts) so that a near form is refused too, or a key of the masker's lane (ml1_, ek1_, ec1_). A
 * tag stands for a value taken out of a text and a key is made from a name, neither a general word; every reader of a project reads its catalog.
 */
const TAG_OR_KEY = '\\[[A-Z][A-Z0-9]*_[^]]*\\]|(ml1|ek1|ec1)_[a-f0-9]{64}';

/**
 * A type of a project's catalog, one row a version: its id, name, typed fields and contract (unit key, subject, succession, reference,
 * personal values, period, common order), by which the ingest writes records and the search reads them; base-vocabulary.json starts it,
 * and core.type_contract_ok (services/core/db/type_contract_ok.sql) holds its documents to one another.
 */
export const recordTypes = core.table("record_types", {
    projectId: holds('id', text("project_id")).notNull(), // Of the key; FK to projects ON DELETE CASCADE: a project's erasure takes its catalog, every version of every type.
    typeName: holds('written', text("type_name")).notNull(), // Of the key: the name a record gives as its type, in snake case.
    version: integer("version").notNull(), // Of the key, from 1: a type changed is a version beside the one its older records name, never that row rewritten.
    typeId: holds('id', text("type_id")).notNull().default(sql`'typ_' || pg_catalog.substr(pg_catalog.md5(pg_catalog.gen_random_uuid()::pg_catalog.text), 1, 24)`), // 'typ_' and 24 lowercase hex, minted by the insert that creates the type, a CSPRNG's as documents.session_id, and kept by every version and every rename: what names a type across calls.
    origin: holds('closed', text("origin")).notNull(), // Who wrote it: 'standard', the base vocabulary; 'auto', the ingest's schema step; 'declared', an administrator (types.ts, declareType).
    standard: holds('written', text("standard")), // The schema.org type it is aligned to, as schema.org/<Name>; NULL for a type aligned to none.
    description: holds('written', text("description")).notNull(), // What a record of the type states: what the schema step reads to choose a type for a passage.
    fields: holds('written', jsonb("fields")).notNull(), // [{name, type, description, required, default?}]: what a record of the type writes and a reader filters on, each field of one of the eight types, whether a record must state it, and the value a write that leaves it out takes.
    unitKey: holds('written', jsonb("unit_key")).notNull(), // The fields that make the unit's key, in its order, exactly those: [], no unit, each record its own.
    personalValues: holds('written', jsonb("personal_values")).notNull().default(sql`'[]'::jsonb`), // [{field, person}]: a field that holds a Tier 3 value, and the field naming the persons who own it; none unless the type says so.
    period: holds('written', jsonb("period")), // Where a record's period comes from: {from, to?, roles?}, {within, roles?}, {at} or {by}, a deadline; NULL, the type has none.
    succession: holds('closed', text("succession")).notNull(), // How a unit's statements follow one another: 'state', one value at a time, a later one replacing it; 'each', occurrences.
    subject: holds('written', jsonb("subject")).notNull(), // The key's fields that name what a record is about: a record that states none of them stands alone; [] with no key.
    reference: holds('written', text("reference")), // An occurrence's own identifier, the field that joins it across sources where a record states it, never a number it cites; NULL, none.
    commonOrder: boolean("common_order").notNull().default(false), // Whether any writer's dated change of the type's facts holds; elsewhere another writer's stands beside it as a challenge.
    state: holds('closed', text("state")).notNull().default("open"), // 'open' or 'closed': a closed version takes no new record, a typed write's or a stage's; its records stand (types.ts, closeType).
    createdByKind: holds('closed', text("created_by_kind")), // The kind of the namespace whose write created the type (OWNER_KINDS): with the document and the class below for a type of origin 'auto', and only then.
    createdBy: holds('person', text("created_by")), // That namespace's id, by which its bound counts its types: a subject's, or an end user's, is personal data, cleared by her account's erasure or her deletion, the class kept (repositories/writerRows.ts). NULL with no creator, or one so cleared.
    createdByDocument: holds('id', text("created_by_document")), // The document of that write, whose speaker and host its class was read from.
    createdByClass: holds('closed', text("created_by_class")), // The class that write showed (search/written.ts, creatorClassOf): an app's id, 'person', 'person_agent', or 'host_' and six hex digits; never a subject's id.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the version was written.
    typedWritesOnly: boolean("typed_writes_only").notNull().default(false), // Whether typed writes alone fill the type, no record of it read out of a text: an administrator's choice for a type they declared (types.ts, declareType and closeType), the type's and so written alike on every version of its id.
}, (t) => [
    primaryKey({ name: "record_types_pk", columns: [t.projectId, t.typeName, t.version] }), // One row a version of a type of a project; it leads record_types_project_fk.
    foreignKey({
        name: "record_types_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its catalog.
    uniqueIndex("record_types_id_uq").on(t.projectId, t.typeId, t.version), // An id names one type, one row a version of it: the target of memories_type_id_fk.
    index("record_types_created_by_idx").on(t.projectId, t.createdByKind, t.createdBy).where(sql`${t.createdBy} IS NOT NULL`), // A writer's types, which its bound counts.
    check("record_types_type_id_chk", sql`type_id ~ '^typ_[a-f0-9]{24}$'`), // 'typ_' and 24 lowercase hex.
    check("record_types_created_by_chk", sql.raw(`(origin = 'auto') = (created_by_kind IS NOT NULL) AND (created_by_kind IS NULL) = (created_by_document IS NULL) AND (created_by_kind IS NULL) = (created_by_class IS NULL) AND (created_by IS NULL OR created_by_kind IS NOT NULL) AND (created_by_kind IS NULL OR created_by_kind IN ${quoted(OWNER_KINDS)}) AND (created_by_kind IS DISTINCT FROM 'app' OR created_by IS NULL OR created_by ~ '^${APP_ID}$') AND (created_by_kind IS DISTINCT FROM 'app_end_user' OR created_by IS NULL OR created_by ~ '^${APP_ID}/.') AND (created_by_document IS NULL OR created_by_document ~ '^doc_[a-f0-9]{32}$') AND (created_by_class IS NULL OR created_by_class ~ '^(person|person_agent|host_[a-f0-9]{6}|${APP_ID})$')`)), // A type a write created names that write -- its namespace, of OWNER_KINDS and of its kind's form, its id perhaps cleared; its document; its class --, and no other does.
    check("record_types_type_name_format_chk", sql`type_name ~ '^[a-z][a-z0-9_]{2,62}$'`), // Snake case, 3 to 63 characters: a name a filter writes as it is.
    check("record_types_type_name_reserved_chk", sql`type_name <> 'table_line'`), // The census of a table's rows is read as a type of its own: a type of the catalog under its name would give one filter two readings.
    check("record_types_version_chk", sql`version >= 1`), // A type's first version is 1.
    check("record_types_origin_chk", sql`origin IN ('standard','auto','declared')`), // The base vocabulary, the schema step, an administrator: no fourth writer.
    check("record_types_state_chk", sql`state IN ('open','closed')`), // A version open to new records, or closed to them.
    check("record_types_typed_writes_only_chk", sql`NOT typed_writes_only OR origin <> 'standard'`), // A type of the base vocabulary, which nobody declares, is filled by texts; a version that a write created may be of a type adopted since.
    check("record_types_standard_chk", sql`standard IS NULL OR standard ~ '^schema\\.org/[A-Z][A-Za-z]{1,63}$'`), // A schema.org type's name, as the base vocabulary writes it.
    check("record_types_description_chk", sql.raw(`${erasableLength('description')} BETWEEN 1 AND 2000`)), // A description is read whole by the schema step, beside every other type's: 1 to 2,000 characters by the erasure's measure (columns.ts, erasableLength), since an erasure rewrites a name in clear in it.
    check("record_types_contract_chk", sql`core.type_contract_ok(fields, unit_key, personal_values, period, succession, subject, reference)`), // The documents and the members, one contract: the function's header says each rule, and why no CHECK of its own can hold it.
    check("record_types_no_tag_or_key_chk", sql.raw(`type_name !~ '${TAG_OR_KEY}' AND ${withoutPlaceholder('description')} !~ '${TAG_OR_KEY}' AND ${withoutPlaceholder('fields::text')} !~ '${TAG_OR_KEY}'`)), // A type holds no tag and no key: a type that names one by them is not created. A name left in clear is neither, and no CHECK sees it: the schema step that writes a type owes its refusal, and the erasure the catalog's text. Read with every [REDACTED] a space (columns.ts, withoutPlaceholder), so that the placeholder an erasure writes for a name in clear never closes a bracket the text left open, which would refuse the erasure.
]);

/**
 * A list of handles, a set of its own grammar's (core.all_distinct, core.all_match): asked of a list that holds one, since an empty list
 * is both, and a CHECK calls the two functions for every row it writes. The CASE keeps the order of evaluation, which an OR would leave to
 * the server.
 */
export const handlesIn = (column: string, grammar: ElementGrammar): SQL =>
    sql`(CASE WHEN pg_catalog.cardinality(${sql.raw(column)}) = 0 THEN true ELSE core.all_distinct(${sql.raw(column)}) AND ${elementsMatch(column, grammar)} END)`;

/**
 * The Tier 3 namespaces of a project: one row a write of a family, 64 random bits the masker mints, reserved in the statement that
 * enqueues the job, with the stamp of what masked the write; a derived write names its sources' namespaces and the call that generated
 * it too, so that an erasure finds every dictionary that holds her.
 */
export const tier3Namespaces = core.table("tier3_namespaces", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE: a project's erasure takes its namespaces.
    ns: holds('id', text("ns")).notNull(), // 16 lowercase hex, written in the write's counted tags and in its dictionary's associated data.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // 'family' or 'message': a namespace has one owner.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space the write is in: FK to clusters ON DELETE CASCADE, a Space's erase takes its namespaces.
    memoryId: holds('id', text("memory_id")).notNull(), // The family's id its dictionary is sealed under: a memory's, the client's memory id; a thread's message's, its family's (core.conversation_messages).
    jobId: holds('id', text("job_id")), // The job that reserved it, for a family's: no FK, a job's row is swept a day past its end and the namespace lives on with its rows.
    maskedBy: holds('closed', text("masked_by")).notNull(), // The stamp of what masked the write, its one canonical text (services/masker/src/maskedBy.ts), the root's generation in it: a query that lists the texts an older masker masked reads it here.
    sources: holds('id', text("sources").array()).notNull().default(sql`'{}'::text[]`), // A derived write's: the namespaces of the writes it was masked from, each once, never its own (derived.mask's provenance, packages/masker-wire); empty for a write of no source, a client's.
    generatingCall: holds('id', text("generating_call")), // A derived write's: the call that generated its texts, by the id the masker reads (GENERATING_CALL_FORMAT); NULL with no source.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the statement that reserved it ran.
}, (t) => [
    primaryKey({ name: "tier3_namespaces_pk", columns: [t.projectId, t.ns] }), // The unique: a duplicate between two owners refuses the statement that reserves it, whole; the same ns in two projects is two rows.
    foreignKey({
        name: "tier3_namespaces_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its namespaces, and through them its dictionaries.
    foreignKey({
        name: "tier3_namespaces_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erase takes its namespaces.
    index("tier3_namespaces_family_idx").on(t.projectId, t.clusterId, t.memoryId), // Leads tier3_namespaces_cluster_fk; a family's namespaces.
    index("tier3_namespaces_sources_idx").using('gin', t.sources).where(sql`pg_catalog.cardinality(${t.sources}) > 0`), // A deletion's walk finds the writes derived from one it takes.
    check("tier3_namespaces_ns_format_chk", sql`ns ~ '^[0-9a-f]{16}$'`), // 64 bits in lowercase hex (services/masker/src/tags/namespace.ts).
    check("tier3_namespaces_owner_chk", sql`owner_kind IN ('family','message') AND memory_id ~ '^[a-f0-9]{32}$'`), // A family's names its memory id; a thread's message its family's, a turn's own id or an answer's, which its dictionary is sealed under.
    check("tier3_namespaces_masked_by_chk", sql`pg_catalog.octet_length(masked_by) BETWEEN 1 AND 4096`), // A stamp's text: a structure of a few short fields.
    check("tier3_namespaces_sources_chk", sql`${handlesIn('sources', NAMESPACE)} AND NOT (ns = ANY (sources))`), // A set of namespaces by their grammar (NAMESPACE), never the write's own: a write is not masked from itself.
    check("tier3_namespaces_provenance_chk", sql.raw(`(pg_catalog.cardinality(sources) = 0) = (generating_call IS NULL) AND (generating_call IS NULL OR generating_call ~ '${GENERATING_CALL_FORMAT}')`)), // A derived write names its sources and the call that generated it, both or neither; the call by GENERATING_CALL_FORMAT, written from it.
    listCheck(t.sources), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * A row's attribution of its Tier 3 values, of the contract's form, each subject a person the row's handles hold -- its tags or its
 * erasure keys --, so that an erasure that finds the row by her handles finds every row that names her as a value's subject
 * (core.value_subjects_ok). Asked of a row that holds one, as handlesIn asks.
 */
export const attributionOf = (): SQL =>
    sql`(CASE WHEN value_subjects IS NULL THEN true ELSE core.value_subjects_ok(value_subjects, pg_catalog.array_cat(tags, erasure_keys)) END)`;

/**
 * A row's tags hold every identity its texts name (core.tags_hold): every strict Tier 1 or 2 tag anywhere in `texts`, the row's own
 * columns, is one of its tags, so that an erasure that finds a row by her tags finds every row whose texts name her. The pattern is
 * IDENTITY_TAG_ANYWHERE (columns.ts), so that the function holds no copy of the types; `unless` skips it, in a CASE, as handlesIn's.
 */
export const tagsHeld = (texts: readonly string[], unless?: string): SQL => {
    const held = `core.tags_hold(tags, ARRAY[${texts.join(', ')}], '${IDENTITY_TAG_ANYWHERE}')`;
    return sql.raw(unless === undefined ? held : `(CASE WHEN ${unless} THEN true ELSE ${held} END)`);
};

/**
 * A period of days with its label, or neither: never an empty range, which is no period,
 * and never a bound at infinity, a second spelling of an open end, which is an unbounded bound (columns.ts, daterange). The label is
 * of 1 to 200 characters by the erasure's measure (columns.ts, erasableLength): an erasure rewrites it.
 */
const periodWithLabel = (period: string, label: string): SQL => sql.raw(`(${period} IS NULL) = (${label} IS NULL)`
    + ` AND (${period} IS NULL OR (NOT pg_catalog.isempty(${period}) AND pg_catalog.isfinite(pg_catalog.lower(${period})) IS NOT FALSE`
    + ` AND pg_catalog.isfinite(pg_catalog.upper(${period})) IS NOT FALSE))`
    + ` AND (${label} IS NULL OR ${erasableLength(label)} BETWEEN 1 AND 200)`);

/**
 * What a version's stage 3 wrote of each table's lines, there at stage 3 alone: by table number, as core.table_lines numbers it, three
 * integer counts, `lines`, `numbered` and `recorded`, neither of the last past the first. A CASE of JSON paths, each read once those before
 * it held (a strict path raises on another shape; an AND's order is the server's); presence read lax, where a missing key is no unknown.
 */
const COVERAGE = sql.raw(`(stage = 3) = (coverage IS NOT NULL) AND (CASE WHEN coverage IS NULL THEN true`
    + ` WHEN pg_catalog.jsonb_typeof(coverage) <> 'object' THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.keyvalue() ? (!(@.key like_regex "^[1-9][0-9]{0,9}$") || @.value.type() != "object")') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.keyvalue() ? (@.key.double() > 2147483647)') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.*.keyvalue() ? (!(@.key == "lines" || @.key == "numbered" || @.key == "recorded") || @.value.type() != "number")') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.*.* ? (@ != @.floor() || @ < 0 || @ > 2147483647)') THEN false`
    + ` ELSE NOT pg_catalog.jsonb_path_exists(coverage, 'lax $.* ? (!exists(@.lines) || !exists(@.numbered) || !exists(@.recorded) || @.recorded > @.lines || @.numbered > @.lines)') END)`);

/**
 * What a version's stage 3 left of its records, by why, with that stage only (stageThree.ts, RecordsResidue): exactly its eight counts, each an
 * integer from 0 within an integer, its sections unread and saturated within its sections, typesAtBound 0 or 1; and its refusals of types,
 * counts from 1 under TYPE_REFUSALS' names alone. As COVERAGE is, each path read once those before it held.
 */
const RESIDUE_KEYS = `ARRAY['sections', 'unread', 'saturated', 'beyondBound', 'refused', 'tooLong', 'dropped', 'typesAtBound', 'typesRefused']::text[]`;
const RECORDS_RESIDUE = sql.raw(`(stage = 3) = (records_residue IS NOT NULL) AND (CASE WHEN records_residue IS NULL THEN true`
    + ` WHEN pg_catalog.jsonb_typeof(records_residue) <> 'object' THEN false`
    + ` WHEN NOT (records_residue ?& ${RESIDUE_KEYS}) OR records_residue - ${RESIDUE_KEYS} <> '{}'::jsonb THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(records_residue - 'typesRefused'::text, 'strict $.* ? (@.type() != "number")') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(records_residue - 'typesRefused'::text, 'strict $.* ? (@ != @.floor() || @ < 0 || @ > 2147483647)') THEN false`
    + ` WHEN pg_catalog.jsonb_typeof(records_residue -> 'typesRefused') <> 'object' THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(records_residue -> 'typesRefused', 'strict $.keyvalue() ? (!(@.key like_regex "^(${TYPE_REFUSALS.join('|')})$")`
    + ` || @.value.type() != "number")') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(records_residue -> 'typesRefused', 'strict $.* ? (@ != @.floor() || @ < 1 || @ > 2147483647)') THEN false`
    + ` ELSE (records_residue ->> 'unread')::int4 <= (records_residue ->> 'sections')::int4`
    + ` AND (records_residue ->> 'saturated')::int4 <= (records_residue ->> 'sections')::int4 - (records_residue ->> 'unread')::int4`
    + ` AND (records_residue ->> 'typesAtBound')::int4 <= 1 END)`);

/**
 * Whether a version's records are short of its text, `residue` its row's records_residue: its stage 3 read it only in part, or nothing of it since a
 * type proposed for it was refused. The one text of documents_not_read_whole_idx's predicate and of the condition of the read that counts such
 * documents (repositories/storeReads.ts, notReadWhole): the server reads a partial index only for a condition it proves the index's own. An equality,
 * which the server, with no statistic of it, takes for one row in two hundred, and so reads the index; a NOT or a <> it takes for nearly every row, and
 * reads the table.
 */
export const recordsShort = (residue: SQLWrapper): SQL =>
    sql`CASE WHEN ${residue} @> '{"unread": 0, "saturated": 0}'::pg_catalog.jsonb THEN 'whole' WHEN ${residue} -> 'unread' <> ${residue} -> 'sections' OR ${residue} -> 'typesRefused' <> '{}'::pg_catalog.jsonb THEN 'short' END = 'short'`;

/**
 * What a version's stage 2 left of its brief, from that stage on (brief.ts, BriefResidue): an object of exactly its six counts, each an
 * integer from 0 within an integer, all but `cut` at most 1; at most one reason it was refused or not asked, none where a brief is stored,
 * and nothing cut of one not stored. As RECORDS_RESIDUE is, each path read once those before it held.
 */
const BRIEF_RESIDUE_KEYS = `ARRAY['unread', 'dropped', 'tooLong', 'bare', 'cut', 'said']::text[]`;
const BRIEF_REFUSALS = `(brief_residue ->> 'unread')::int4 + (brief_residue ->> 'dropped')::int4 + (brief_residue ->> 'tooLong')::int4 + (brief_residue ->> 'said')::int4`;
const BRIEF_RESIDUE = sql.raw(`(stage >= 2) = (brief_residue IS NOT NULL) AND (CASE WHEN brief_residue IS NULL THEN true`
    + ` WHEN pg_catalog.jsonb_typeof(brief_residue) <> 'object' THEN false`
    + ` WHEN NOT (brief_residue ?& ${BRIEF_RESIDUE_KEYS}) OR brief_residue - ${BRIEF_RESIDUE_KEYS} <> '{}'::jsonb THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(brief_residue, 'strict $.* ? (@.type() != "number")') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(brief_residue, 'strict $.* ? (@ != @.floor() || @ < 0 || @ > 2147483647)') THEN false`
    + ` WHEN pg_catalog.jsonb_path_exists(brief_residue - 'cut'::text, 'strict $.* ? (@ > 1)') THEN false`
    + ` ELSE ${BRIEF_REFUSALS} <= 1 AND (brief IS NULL OR ${BRIEF_REFUSALS} = 0)`
    + ` AND (brief IS NOT NULL OR ((brief_residue ->> 'bare')::int4 = 0 AND (brief_residue ->> 'cut')::int4 = 0)) END)`);

/**
 * A project's erasure mark: the erasures of a person it has seen, its row made with the project (core.erasure_mark_born), moved and held by
 * each erasure to its end, and held by every writer of her rows as the mark's rule says (sealedIngestFacts.ts, erasureMarkHeld). Not a
 * column of core.projects, whose row every commit reads FOR SHARE: an erasure would hold all.
 */
export const erasureMarks = core.table("erasure_marks", {
    projectId: holds('id', text("project_id")).notNull().primaryKey(), // The project; FK to projects ON DELETE CASCADE.
    mark: bigint("mark", { mode: 'number' }).notNull(), // The erasures of a person the project has seen, from 0: what a stage names (documents.erasure_mark).
}, (t) => [
    foreignKey({
        name: "erasure_marks_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its mark.
    check("erasure_marks_mark_chk", sql`mark >= 0`), // A count, from 0.
]);

/**
 * The receipt's tickets: every request a door admits takes the next in its first statement, before any masking, and a version's place
 * among its document's is its first admitted page's (services/core/src/repositories/maskedIngest.ts). Of SEQUENCE_FORM (emit.ts): its
 * values in the order of the calls, across sessions; never set by the service's role, which takes them alone (grants.sql).
 */
export const receiptTickets = core.sequence("receipt_tickets", { startWith: 1, increment: 1, minValue: 1, maxValue: Number.MAX_SAFE_INTEGER, cache: 1, cycle: false });

/**
 * The most names a document's session keeps (core.documents.session_known): the newest its pages proposed, which a page of it is masked
 * against before the project's newest. Provisional, to the final benchmark: the row's bytes, past about 2 kB a TOASTed write at each page.
 */
export const SESSION_KNOWN_BOUND = 256;

/**
 * A writer's document in a Space: the version a reader sees, the read rule's facts (readRule.ts), how far its stages came, each move's mark
 * held in its transition and fingerprint at the commit (documentStageMarks.test.ts, stageNets.test.ts); its lock puts its receipts in a line.
 * The guard (documentStages.ts), no key, keeps the newest version; only a stage's transaction and an erasure write its masked columns.
 */
export const documents = core.table("documents", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key and of the FK to clusters: a project's erasure, and its Space's, take the row.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space the document is in, and every row of it.
    documentId: holds('id', text("document_id")).notNull(), // The core's id of the document, minted at its first receipt: 'doc_' and 32 lowercase hex, unique in the project.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The writer's namespace, its kind, as memories.owner_kind: the read rule's.
    ownerId: holds('person', text("owner_id")).notNull(), // The namespace's id, as memories.owner_id.
    sourceDoc: holds('id', text("source_doc")).notNull(), // The client's id of the document: one row a writer's document in a Space.
    receivedVersion: integer("received_version").notNull(), // The versions received, counted from 1 at the first receipt: the number the newest receipt took.
    receivedTicket: bigint("received_ticket", { mode: 'number' }).notNull().default(sql`pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass)`), // The ticket of the newest received version's first admitted page (core.receipt_tickets): a page of no version received whose ticket is below it is overtaken. A row no route wrote takes the next one.
    admittedOrder: integer("admitted_order").notNull().default(1), // The pages the route admitted of the document, from 1: one more for each, overtaken pages among them, and for the end that closes its open version (documentStages.ts, endHeldOf), whose move puts two receipts of the document in a line, GB006 when it moved since a statement's snapshot. 1 for a row no route wrote.
    openVersion: holds('id', text("open_version")), // The id of the version sent whole open on the document, null when none is: from its first page's admission until every page of its list is admitted, a newer version is received, a week passes with no page held for the document, or a page sent alone closes it, which is refused while it is open and names it not (409 version_open).
    openPages: integer("open_pages").notNull().default(0), // The pages of the open version's list not admitted yet, 0 when none is open: the version is complete when it reaches 0.
    sessionId: holds('id', text("session_id")).notNull().default(sql`pg_catalog.md5(pg_catalog.gen_random_uuid()::pg_catalog.text)`), // The document's session in the masker (packages/masker-wire, MaskSession): 16 bytes of a CSPRNG in hex the receipt mints at the first, never a version's id nor another document's. A row no route wrote takes a random one.
    sessionKnown: holds('person', text("session_known").array()).notNull().default(sql`'{}'::text[]`), // The name identities the document's pages proposed, by id, newest last, at most SESSION_KNOWN_BOUND: what its later pages are masked against first. An erasure clears it on the documents it locks.
    version: integer("version").notNull().default(0), // The version a reader sees, 0 until a first stage commits: its passages, and its brief and records once their stages have.
    stage: integer("stage").notNull().default(0), // How far the version a reader sees has committed: 1 its passages, 2 its brief, 3 its records; 0 with no version.
    versionAt: timestamp("version_at", { withTimezone: true, mode: 'date' }), // The version a reader sees, its receipt: the arrival of the page whose admission completed it, copied by its first stage from its job, which the sweep takes. NULL before a first stage, and only then.
    versionTicket: bigint("version_ticket", { mode: 'number' }), // That page's receipt ticket, beside it: of two versions received at one instant, the lower ticket is the earlier. With version_at or neither.
    speaker: holds('closed', text("speaker")), // Who spoke the version a reader sees: 'person' or 'agent' (DOCUMENT_SPEAKERS), its receipt's declaration, under which every page it holds was written (stageOne.ts, compose), copied by its first stage.
    source: holds('closed', text("source")), // What its pages are: 'document', a text uploaded, or 'said', a statement (DOCUMENT_SOURCES), declared with the speaker.
    host: holds('digest', text("host")), // The MCP host that wrote its pages for their person, the digest of its OAuth client's id the edge admitted, declared with them; NULL where no host wrote them.
    zone: integer("zone"), // The speaker's zone at the version's receipt, in minutes east of UTC (DOCUMENT_ZONES), its receipt's, copied by its first stage: a memory said's that is no copy, what its day is read in (stated_day); a document, a page or a copy keeps none, its day a bound in UTC. NULL where its write named none, read as UTC.
    replacesDocument: holds('id', text("replaces_document")), // The memory the version a reader sees replaces, by the core's id, minted at that memory's first receipt: copied by the version's first stage from the write it takes (core.ingest_jobs.replaces_document), cleared by a version that names none and by that memory's deletion, which locks the row with it (repositories/storeErasure.ts, heldWithBinders). It names that receipt and the version below, no key and no text: the memory's new version or a new memory under its id leaves it naming none a reader sees.
    replacesVersion: integer("replaces_version"), // The version of that memory the write's second statement read visible under the writer's read rule, from 1: with replaces_document or neither.
    replacesBecause: holds('closed', text("replaces_because")), // Why the write replaces it: 'changed' or 'wrong' (REPLACEMENT_REASONS); with replaces_document or neither.
    writerKey: holds('id', text("writer_key")), // The key that wrote the version a reader sees, by its lineage -- the first key of its rotations and adoptions, as an ingest's job names its actor and a closing grant names a key (core.closing_grants) --: every write its first stage took and the version whose pages it carries, by one lineage; none where a subject wrote it, or two lineages did.
    administered: boolean("administered").notNull().default(false), // Whether the version a reader sees was written under the project's mandate: every write its first stage took, and the version whose pages it carries, by a subject that was the project's owner or an administrator when the write's first statement read its facts (core.ingest_jobs.administered); a key's never; false before a first stage.
    copied: boolean("copied").notNull().default(false), // Whether it is a gesture's copy of a statement said before it (core.memory_ids.published_from), from its first receipt on: a copy states no day of its own, its words said before its receipt.
    sourceFingerprint: holds('digest', text("source_fingerprint")), // The SHA-256, 64 lowercase hex, of the passages the version's first stage stored, read back from them; every later stage and record of the version names it. An erasure that rewrites the passages leaves it: what refuses a stage masked before the erasure is the erasure mark.
    erasureMark: holds('count', bigint("erasure_mark", { mode: 'number' }).array()), // [version, stage, mark]: the project's erasure mark (core.erasure_marks) the stage that brought the row to this version and this stage read before it masked, named in that transition with the version and the stage it is for, which moves the row only where the project's mark it holds is that one (sealedIngestFacts.ts, erasureMarkHeld); and documents_marks_chk refuses a transition that writes none, whose kept triple is the last transition's and so of another stage or version. A transition that keeps the row's mark by writing the triple's other elements, or copies it, names a mark it did not read before it masked: the writer's order, which no check sees, is the triple written whole, from the mark read. NULL with no version.
    recordsMark: bigint("records_mark", { mode: 'number' }), // The mark the version's stage 3 named, its records' (memories.erasure_mark): with the version and the fingerprint, the target of memories_source_fk, so that a record commits only with its version's stage 3 and that stage's mark. NULL before stage 3.
    coverage: holds('count', jsonb("coverage")), // What the version's stage 3 wrote of each table's lines, by the table's number: its lines, those the stage numbered, and those it recorded (the ingest writes the rows' coverage). With stage 3 and only then.
    recordsResidue: holds('count', jsonb("records_residue")), // What the version's stage 3 left of its records: its sections, those it read nothing of and those it read in part (saturated), and the records past a bound, refused, too long for the masker, or of no record's shape; the type proposals refused, by why, its schema step's and those its commit left past the writer's bound or whose contract the catalog's refused; and whether its schema step read its writer's types at their bound. With stage 3 and only then.
    spacePublication: holds('person', jsonb("space_publication")), // The document's publication to its Space, the read rule's, as memories.space_publication, naming the document's own id.
    maskedOff: holds('closed', text("masked_off").array()).notNull().default(sql`'{}'::text[]`), // The categories the masking of the version a reader sees left in clear, each once: its pages' writes' profiles', which its first stage reads off their stamps (MASKING_SWITCHABLE). What a change of the project's profile that masks one of them again withholds the version for (projects.ts).
    withheldAt: timestamp("withheld_at", { withTimezone: true, mode: 'date' }), // When a change of the project's masking profile withheld the version a reader sees, its masking having left in clear a category the change masks: the read rule reads it as a tombstone (storeReads.ts, DOCUMENT_READ_COLUMNS) and no stage sends it to a model, until a version masked under the profile then replaces it. NULL for a version no change withheld.
    brief: holds('written', jsonb("brief")), // The document's brief once its stage 2 has committed: masked as its source was, an object of title, kind, summary, parties, defined_terms and sections.
    briefNs: holds('id', text("brief_ns")), // The namespace of the brief's derived write (core.tier3_namespaces), whose dictionary holds the brief's forms: with the brief or neither, so that the erasure's runner reseals it without her forms. FK to tier3_namespaces, deferred (documents_brief_ns_fk).
    typedRecords: holds('written', jsonb("typed_records")), // A typed write's records from its stage 1 to its stage 3, which writes them and clears it: its selector, each record's values masked as the write's text was and the passage it cites (stageOne.ts).
    briefResidue: holds('count', jsonb("brief_residue")), // What the version's stage 2 left of its brief: refused -- its source past the masker's budget, its answer no brief, its least past the masker's bounds -- or cut to hold it within them, by why. From stage 2 on.
    documentPeriod: holds('written', daterange("document_period")), // The period the document is of, as its brief writes it (a fiscal year is an interval with its label); NULL is unknown.
    documentPeriodLabel: holds('written', text("document_period_label")), // How the brief names that period, masked as the brief is: with the period or neither.
    issued: holds('written', date("issued", { mode: 'string' })), // The day the document says it was issued, as its brief writes it: NULL where it states none.
    tags: holds('person', text("tags").array()).notNull().default(sql`'{}'::text[]`), // The identities the brief and its period's label name, Tier 1 and 2 tags, each once: what an erasure finds them by.
    erasureKeys: holds('person', text("erasure_keys").array()).notNull().default(sql`'{}'::text[]`), // The erasure keys of the names the brief holds in clear (ek1_), each once: the masker's.
    pieceKeys: holds('person', text("piece_keys").array()).notNull().default(sql`'{}'::text[]`), // The keys of the words of those names (ec1_), each once: an erasure's candidates.
    valueSubjects: holds('person', jsonb("value_subjects")), // Who each Tier 3 value of the brief belongs to (core.value_subjects_ok); NULL when nobody attributed them.
    personalTags: holds('person', text("personal_tags").array()).notNull().default(sql`'{}'::text[]`), // The Tier 3 values of the brief marked a person's -- by its derived write, or by the page whose value it copies --, each once: what stage 3's attribution never makes nobody's. An erasure takes out those it redacts.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // The first receipt.
    spaceKey: holds('key', text("space_key")).notNull().generatedAlwaysAs(sql`pg_catalog.md5(project_id || '/' || cluster_id)`), // Its Space's key, its partitions' (lexical.ts, spaceKeyOf), computed of the row: a passage names it (passages_version_fk).
    // The day its statements were made, computed of the row once for its stages and every reader: the day it says it was issued; else a
    // one-day period's day, read as the day stated; else its version's receipt's date, a memory said's writtenAt in its
    // speaker's zone, which no other row keeps (documents_provenance_chk), UTC where none, and for a document or a copy the latest it can be,
    // in UTC. day_stated: the row states that day, issued, of one day or said, never a bound alone; day_attested: a relative time may be
    // placed on it, an issued day or a memory said that is no copy.
    statedDay: holds('written', date("stated_day", { mode: 'string' })).generatedAlwaysAs(sql`coalesce(issued, CASE WHEN pg_catalog.upper(document_period) = pg_catalog.lower(document_period) + 1 THEN pg_catalog.lower(document_period) END, (pg_catalog.timezone(pg_catalog.make_interval(0, 0, 0, 0, 0, coalesce(zone, 0)), version_at))::pg_catalog.date)`),
    dayStated: boolean("day_stated").generatedAlwaysAs(sql`CASE WHEN issued IS NOT NULL THEN true WHEN version_at IS NULL THEN NULL ELSE (pg_catalog.upper(document_period) = pg_catalog.lower(document_period) + 1) IS TRUE OR (${sql.raw(SAID_ATTESTED)}) END`),
    dayAttested: boolean("day_attested").generatedAlwaysAs(sql`CASE WHEN issued IS NOT NULL THEN true WHEN version_at IS NULL THEN NULL ELSE ${sql.raw(SAID_ATTESTED)} END`),
}, (t) => [
    primaryKey({ name: "documents_pk", columns: [t.projectId, t.documentId] }), // One row a document, by the core's id.
    foreignKey({
        name: "documents_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erasure, and through it its project's, takes its documents, and through them every row of them.
    index("documents_cluster_idx").on(t.projectId, t.clusterId), // Leads documents_cluster_fk: a Space's delete finds its documents.
    uniqueIndex("documents_source_uq").on(t.projectId, t.clusterId, t.ownerKind, t.ownerId, t.sourceDoc), // One row a writer's document in a Space: a receipt of it again is its next version.
    uniqueIndex("documents_version_uq").on(t.projectId, t.documentId, t.version), // The target of written_as_one_version_fk: a form is of the version a reader sees, or is not.
    uniqueIndex("documents_space_uq").on(t.projectId, t.documentId, t.version, t.spaceKey), // The target of passages_version_fk: a passage is of that version and of its document's Space, by the key its words' partition is named by.
    uniqueIndex("documents_net_uq").on(t.projectId, t.clusterId, t.ownerKind, t.ownerId, t.documentId, t.version, t.sourceFingerprint, t.recordsMark), // The target of memories_source_fk, the net: a record is of the document's Space, owner, version and source, and of its version's stage 3 under the mark that stage named.
    index("documents_tags_idx").using('gin', t.tags).where(sql`pg_catalog.cardinality(${t.tags}) > 0`), // An erasure finds a brief by a tag it names.
    index("documents_erasure_keys_idx").using('gin', t.erasureKeys).where(sql`pg_catalog.cardinality(${t.erasureKeys}) > 0`), // ... and by a name it holds in clear.
    index("documents_piece_keys_idx").using('gin', t.pieceKeys).where(sql`pg_catalog.cardinality(${t.pieceKeys}) > 0`), // An erasure's candidates: a brief holding a word of the name.
    // documents_brief_ns_fk, a brief's derived write not retired from under it, is deferred (deferred-foreign-keys.json), as memories_tier3_ns_fk.
    index("documents_brief_ns_idx").on(t.projectId, t.briefNs), // Leads documents_brief_ns_fk; whether a brief still names a write's dictionary, when its namespace is retired.
    index("documents_masked_off_idx").on(t.projectId).where(sql`pg_catalog.cardinality(masked_off) > 0 AND withheld_at IS NULL`), // The versions a change of the profile may withhold, by project: those whose masking left a category in clear, not withheld yet.
    index("documents_replaces_idx").on(t.projectId, t.replacesDocument).where(sql`replaces_document IS NOT NULL`), // The documents whose version replaces a memory, by that memory: what its deletion locks with it and clears (repositories/storeErasure.ts, heldWithBinders), and each unit's replacements a read finds.
    index("documents_not_read_whole_idx").on(t.projectId, t.clusterId).where(recordsShort(t.recordsResidue)), // The documents whose records are short of their text, by Space: what a set of records says was not read for it (repositories/storeReads.ts, notReadWhole), which so reads no row of another. Not by document: each entry its own, the index would be ten times as large, and lead to rows all over the table.
    ...ownerChecks('documents'), // The namespace's kind among the kernel's, and its id of its kind's format, as memories holds them.
    check("documents_document_id_chk", sql`document_id ~ '^doc_[a-f0-9]{32}$'`), // The core mints it: 16 random bytes in hex, after its kind.
    check("documents_source_doc_chk", sql`source_doc ~ '^(pdf_[a-f0-9]{16}|mem_[a-f0-9]{32}|itm_[a-f0-9]{32})$'`), // The three forms of a document the route receives (maskedIngest.ts): a PDF's, the client's id; a memory's, 'mem_' and its memory id; a connector item's, 'itm_' and 32 hex of the SHA-256 of its source, U+0000 and its external id.
    check("documents_admission_chk", sql`admitted_order >= 1 AND open_pages >= 0 AND (open_version IS NULL) = (open_pages = 0) AND (open_version IS NULL OR (open_version ~ '^[a-f0-9]{32}$' AND source_doc ~ '^pdf_'))`), // A page admitted; a version open while a page of its list is left to admit, and only then, by its id, and only on a document sent page by page.
    check("documents_version_chk", sql`received_version >= 1 AND version BETWEEN 0 AND received_version AND stage BETWEEN 0 AND 3 AND (version = 0) = (stage = 0)`), // A receipt numbered; a version seen is one received; a stage only of a version.
    check("documents_received_ticket_chk", sql`received_ticket >= 1`), // A ticket of core.receipt_tickets, from 1.
    check("documents_typed_records_chk", sql`typed_records IS NULL OR (stage BETWEEN 1 AND 2 AND source_doc ~ '^mem_' AND pg_catalog.jsonb_typeof(typed_records) = 'object')`), // A typed write's records in flight: a memory's, from its stage 1 to its stage 3, which clears them.
    check("documents_version_at_chk", sql`(stage = 0) = (version_at IS NULL) AND (version_at IS NULL) = (version_ticket IS NULL) AND (version_ticket IS NULL OR version_ticket >= 1)`), // A version a reader sees holds its receipt's instant and its ticket, from 1; a document before its first stage neither.
    check("documents_provenance_chk", sql.raw(`(stage = 0) = (speaker IS NULL) AND (stage = 0) = (source IS NULL) AND (speaker IS NULL OR speaker IN ${quoted(DOCUMENT_SPEAKERS)}) AND (source IS NULL OR source IN ${quoted(DOCUMENT_SOURCES)}) AND (host IS NULL OR (stage >= 1 AND host ~ '^[a-f0-9]{64}$')) AND (zone IS NULL OR (stage >= 1 AND ${SAID_ATTESTED})) AND ${zoneWithin('zone')}`)), // A version a reader sees holds its writing, DOCUMENT_SPEAKERS and DOCUMENT_SOURCES, written from them, its host's digest where one wrote it, and a memory said that is no copy its zone within DOCUMENT_ZONES where its write named one, its day read in it; any other row, and a document before its first stage, none.
    check("documents_replaces_chk", sql.raw(`(replaces_document IS NULL) = (replaces_version IS NULL) AND (replaces_document IS NULL) = (replaces_because IS NULL) AND (replaces_document IS NULL OR (stage >= 1 AND source_doc ~ '^mem_' AND replaces_document ~ '^doc_[a-f0-9]{32}$' AND replaces_document <> document_id AND replaces_version >= 1 AND replaces_because IN ${quoted(REPLACEMENT_REASONS)}))`)), // A replacement named whole or not at all, by a memory's version a reader sees, of another document's id and a version from 1, and why, REPLACEMENT_REASONS written from it.
    check("documents_writer_key_chk", sql`writer_key IS NULL OR (stage >= 1 AND owner_kind <> 'subject' AND writer_key ~ '^key_[a-f0-9]{24}$')`), // A key's lineage from a first stage on, of its form, on an app's namespace or its end user's: a subject's has none.
    check("documents_administered_chk", sql`NOT administered OR (stage >= 1 AND owner_kind = 'subject')`), // A mandate from a first stage on, and a subject's namespace's alone: a key writes in an app's.
    check("documents_copied_chk", sql`NOT copied OR source_doc ~ '^mem_'`), // A copy is a memory's: a gesture copies a statement said, never a document.
    check("documents_session_chk", sql`session_id ~ '^[a-f0-9]{32}$' AND pg_catalog.cardinality(session_known) <= ${sql.raw(String(SESSION_KNOWN_BOUND))} AND ${handlesIn('session_known', IDENTITY_ID)}`), // A session's id of its form; its names a set of identities' ids, within SESSION_KNOWN_BOUND, written from it.
    check("documents_fingerprint_chk", sql`(stage = 0) = (source_fingerprint IS NULL) AND (source_fingerprint IS NULL OR source_fingerprint ~ '^[a-f0-9]{64}$')`), // A version's passages have a fingerprint from its first stage on, and only then.
    check("documents_marks_chk", sql`(stage = 0) = (erasure_mark IS NULL) AND (erasure_mark IS NULL OR (pg_catalog.cardinality(erasure_mark) = 3 AND erasure_mark[1] = version AND erasure_mark[2] = stage AND erasure_mark[3] >= 0)) AND (stage = 3) = (records_mark IS NOT NULL) AND (records_mark IS NULL OR records_mark = erasure_mark[3])`), // A version's transitions name a mark from its first stage on, each for its own version and stage, so that no transition leaves it out -- a document's first stage, a later stage, a new version's first --; its records' mark is its stage 3's, and only then.
    check("documents_brief_chk", sql`(brief IS NULL OR (stage >= 2 AND CASE WHEN pg_catalog.jsonb_typeof(brief) <> 'object' THEN false ELSE brief - ARRAY['title','kind','summary','parties','defined_terms','sections']::text[] = '{}'::jsonb END)) AND (brief IS NOT NULL OR (document_period IS NULL AND issued IS NULL AND pg_catalog.cardinality(tags) = 0 AND pg_catalog.cardinality(erasure_keys) = 0 AND pg_catalog.cardinality(piece_keys) = 0 AND value_subjects IS NULL AND pg_catalog.cardinality(personal_tags) = 0))`), // A brief from its stage on, an object of the brief's keys and no other -- a CASE, as memories_unit_key_chk's, so that a brief of another type is refused rather than an error: the keys' difference raises on a scalar, and an AND leaves the order of its terms to the server --; what the brief writes -- its period, its day, its handles, its attribution, its personal marks -- only with it, so that a version's first stage leaves none of the version before.
    check("documents_period_chk", periodWithLabel('document_period', 'document_period_label')), // A period with its label or neither (periodWithLabel).
    check("documents_handles_chk", sql`${handlesIn('tags', IDENTITY_TAG)} AND ${handlesIn('erasure_keys', ERASURE_KEY)} AND ${handlesIn('piece_keys', PIECE_KEY)}`), // Each list a set of its own kind of handle, by its grammar.
    check("documents_value_subjects_chk", attributionOf()), // The attribution's form, its subjects persons the row names (attributionOf).
    check("documents_personal_tags_chk", handlesIn('personal_tags', TIER3_TAG)), // A set of Tier 3 tags, by their grammar (TIER3_TAG).
    check("documents_brief_ns_chk", sql`(brief IS NULL) = (brief_ns IS NULL) AND (brief_ns IS NULL OR brief_ns ~ '^[0-9a-f]{16}$')`), // The brief's derived write named with the brief, or neither, so that a version's first stage leaves none of the version before; a namespace's 16 lowercase hex.
    check("documents_brief_residue_chk", BRIEF_RESIDUE), // The brief's residue from stage 2 on, of its shape (BRIEF_RESIDUE).
    check("documents_coverage_chk", COVERAGE), // The rows' coverage with stage 3, of its shape (COVERAGE).
    check("documents_records_residue_chk", RECORDS_RESIDUE), // The records' residue with stage 3, of its shape (RECORDS_RESIDUE).
    check("documents_tags_hold_chk", tagsHeld(['brief::text', 'document_period_label'], 'brief IS NULL')), // Every identity the brief and its period's label name, held by the tags (tagsHeld); a row of no brief has none, by documents_brief_chk.
    listCheck(t.tags), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.erasureKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.pieceKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.erasureMark), // One dimension from subscript 1 and no NULL element (lists.ts); documents_marks_chk holds its three.
    listCheck(t.sessionKnown), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    check("documents_masked_off_chk", sql.raw(`masked_off <@ ARRAY[${MASKING_SWITCHABLE.map((c) => `'${c}'`).join(',')}]::text[] AND core.all_distinct(masked_off) AND (stage >= 1 OR pg_catalog.cardinality(masked_off) = 0)`)), // MASKING_SWITCHABLE, written from it, each once; a version's from its first stage on.
    check("documents_withheld_chk", sql`withheld_at IS NULL OR stage >= 1`), // A version withheld is one a first stage committed.
    listCheck(t.maskedOff), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.personalTags), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * A deleted document's fence, by its source, as documents_source_uq keys it, named by a digest, so that it names no writer and outlives what one
 * wrote: the receipt ticket its last deletion took, below which a write admitted before a deletion is refused, and every version its deletions
 * left short of its last page, whose pages are refused whenever admitted (core.document_fenced; repositories/maskedIngest.ts). Kept as long as its Space.
 */
export const documentFences = core.table("document_fences", {
    projectId: holds('id', text("project_id")).notNull(), // The key's first part, and of the FK to its Space.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space, whose erasure, and its project's, takes the fence.
    sourceKey: holds('digest', text("source_key")).notNull(), // The source's, core.document_fence_key of its writer's namespace and the client's id of the document: a SHA-256, which names neither.
    ticket: bigint("ticket", { mode: 'number' }).notNull(), // core.receipt_tickets taken by the last deletion's last statement: a write whose door took a lower one is refused.
    openVersions: holds('id', text("open_versions").array()).notNull().default(sql`'{}'::text[]`), // The versions sent whole its deletions found short of their last page, the one open and those over (storeErasure.ts, unfinishedVersions): their pages are refused.
}, (t) => [
    primaryKey({ name: "document_fences_pk", columns: [t.projectId, t.clusterId, t.sourceKey] }), // One fence a source, read by the reception and moved by a deletion by its key.
    foreignKey({
        name: "document_fences_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erasure, and through it its project's, takes its fences.
    check("document_fences_source_key_chk", sql`source_key ~ '^[0-9a-f]{64}$'`), // A SHA-256, in lowercase hex.
    check("document_fences_ticket_chk", sql`ticket >= 1`), // A ticket of core.receipt_tickets.
    check("document_fences_open_versions_chk", elementsMatch('open_versions', VERSION_ID)), // Each a version's id of its grammar.
    listCheck(t.openVersions), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/** What a document's change row says it was: a new version, a later stage, an erasure's rewrite, its deletion (the surface's FEED_CHANGES, held equal by http/feedRoute.test.ts). */
export const DOCUMENT_CHANGES = ['version', 'stage', 'erased', 'deleted'] as const;

/** A type's id in a list of them, as record_types_type_id_chk holds one: the hex uncounted in the pattern and the 28 characters in the range, as SPACE_ID's. */
const TYPE_ID_ELEMENT: ElementGrammar = { pattern: '^typ_[a-f0-9]+$', lengths: '[28,28]' };

/** A document's id as a change row's list holds one: 'doc_' and 32 hex. */
const DOCUMENT_ID_ELEMENT: ElementGrammar = { pattern: '^doc_[a-f0-9]+$', lengths: '[36,36]' };

/**
 * What changed of a document, as a follower reads it (repositories/documentChanges.ts): one row a document, keyed to its Space and never to its
 * row, so that it outlives it as its tombstone; written by the statement that moved the row, stamped at the commit (core.change_ticketed).
 * Ids, counts, closed words, a digest and instants, no value and no name.
 */
export const documentChanges = core.table("document_changes", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key, and of the FK to its Space.
    clusterId: holds('id', text("cluster_id")).notNull(), // The document's Space: its erasure, and its project's, takes the row, and the read's window walks it.
    documentId: holds('id', text("document_id")).notNull(), // The core's id of the document, as core.documents keys it: no FK, so that its deletion leaves the row.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The read rule's facts, as each writer holds the document's: its namespace's kind,
    ownerId: holds('person', text("owner_id")).notNull(), // its id, a person's subject derived under the core's owner key (changeOwners.ts),
    spacePublication: holds('person', jsonb("space_publication")), // and its publication to its Space, naming the document's id and that owner.
    version: integer("version").notNull(), // The version a reader sees, as the row's last change left it.
    stage: integer("stage").notNull(), // How far that version has committed, 1 to 3.
    change: holds('closed', text("change")).notNull(), // What its last change was (DOCUMENT_CHANGES).
    changes: integer("changes").notNull(), // How many changes it folded, from 1: with the document's id, the id of the event a follower is told.
    typeIds: holds('id', text("type_ids").array()).notNull().default(sql`'{}'::text[]`), // The type ids of its records now.
    typeIdsEver: holds('id', text("type_ids_ever").array()).notNull().default(sql`'{}'::text[]`), // Every type id it ever held: what a follower by type is matched against.
    source: holds('closed', text("source")).notNull(), // Its version's writing, copied from its row: what it is (DOCUMENT_SOURCES),
    speaker: holds('closed', text("speaker")).notNull(), // who spoke it (DOCUMENT_SPEAKERS),
    host: holds('digest', text("host")), // and the MCP host that wrote it for its person, the digest core.documents holds; NULL where none did.
    versionAt: timestamp("version_at", { withTimezone: true, mode: 'date' }).notNull(), // Its version's receipt, the document's version_at.
    replacesDocument: holds('id', text("replaces_document")), // The memory its version replaces, as the document's row binds it: named to a reader who may read that memory.
    replacedEver: holds('id', text("replaced_ever").array()).notNull().default(sql`'{}'::text[]`), // Every memory its versions replaced, kept past a link dropped: a follower by type is matched through each, under its rule.
    changedAt: timestamp("changed_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When its last change was written: a tombstone's age, which the sweep reads.
    ticket: bigint("ticket", { mode: 'number' }), // The commit's order in its project, core.vocabulary_generations taken under the project's lock at the commit; NULL until then.
}, (t) => [
    primaryKey({ name: "document_changes_pk", columns: [t.projectId, t.documentId] }), // One row a document, upserted by its key.
    foreignKey({
        name: "document_changes_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erasure, and through it its project's, takes its rows, and leaves no tombstone.
    index("document_changes_window_idx").on(t.projectId, t.clusterId, t.ticket), // Leads the FK: the read's window, a Space's changes in ticket order.
    index("document_changes_tombstone_idx").on(t.changedAt).where(sql`change = 'deleted'`), // The sweep of tombstones past their keep, the oldest first.
    check("document_changes_document_id_chk", sql`document_id ~ '^doc_[a-f0-9]{32}$'`), // The core's id of a document.
    ...ownerChecks('document_changes'), // The namespace's kind among the kernel's, and its id of its kind's format.
    check("document_changes_version_chk", sql`version >= 1 AND stage BETWEEN 1 AND 3 AND changes >= 1`), // A version a reader sees, at a stage, and its changes counted.
    check("document_changes_change_chk", sql.raw(`change IN ${quoted(DOCUMENT_CHANGES)}`)), // DOCUMENT_CHANGES, written from it.
    check("document_changes_writing_chk", sql.raw(`speaker IN ${quoted(DOCUMENT_SPEAKERS)} AND source IN ${quoted(DOCUMENT_SOURCES)} AND (host IS NULL OR host ~ '^[a-f0-9]{64}$')`)), // As core.documents holds them.
    check("document_changes_type_ids_chk", sql`core.all_distinct(type_ids) AND ${elementsMatch('type_ids', TYPE_ID_ELEMENT)} AND core.all_distinct(type_ids_ever) AND ${elementsMatch('type_ids_ever', TYPE_ID_ELEMENT)}`), // Each a type's id, once.
    check("document_changes_replaces_chk", sql`replaces_document IS NULL OR (replaces_document ~ '^doc_[a-f0-9]{32}$' AND replaces_document <> document_id)`), // Another document's id.
    check("document_changes_replaced_ever_chk", sql`core.all_distinct(replaced_ever) AND ${elementsMatch('replaced_ever', DOCUMENT_ID_ELEMENT)}`), // Documents' ids, each once, as replaces_document held them.
    check("document_changes_ticket_chk", sql`ticket IS NULL OR ticket >= 1`), // A value of the sequence.
    listCheck(t.typeIds), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.typeIdsEver), // The same.
    listCheck(t.replacedEver), // The same.
]);

/**
 * A version of a document as the route received it, numbered at its receipt (the document's received_version moved on by one) and read
 * by the stages by its key: complete once every page of its list is admitted, each counted once (core.received_pages), or closed by a page
 * sent alone; the statement that completes it enqueues its first stage (services/core/src/repositories/maskedIngest.ts). One incomplete that is
 * not the document's open version is over: no page of it is taken any more, and none is read.
 */
export const documentReceipts = core.table("document_receipts", {
    projectId: holds('id', text("project_id")).notNull(), // Of the key, and of the FK to the document's row: a project's erasure, a Space's and a document's take the row.
    documentId: holds('id', text("document_id")).notNull(), // The document received, by the core's id.
    version: integer("version").notNull(), // The number the version took at its receipt, the document's received_version then, from 1.
    versionId: holds('id', text("version_id")), // The client's id of a version sent whole, 32 lowercase hex (packages/masker-wire, DOCUMENT_VERSION); NULL for a page sent alone, a memory's write and an item's.
    pages: holds('count', text("pages")).notNull(), // Its page set, as runs in parsePageList's one spelling (packages/masker-wire): a version's list, as its first page named it; a page sent alone's, that of the newest version received before it that a reader gets or may get, with its page added; a memory's and an item's, '1'.
    complete: boolean("complete").notNull(), // Every page of its set admitted, or closed by a page sent alone, with what it has: its first stage enqueued by the statement that completed it.
    speaker: holds('closed', text("speaker")).notNull(), // The version's declaration, its first page's as its door held it to the credential (DOCUMENT_SPEAKERS): every later page of it, and a page sent alone that keeps its pages, declares the same or is refused (maskedIngest.ts); its first stage writes it as the version's writing.
    source: holds('closed', text("source")).notNull(), // What its pages are (DOCUMENT_SOURCES), declared with the speaker and held to it alike.
    host: holds('digest', text("host")), // The MCP host that wrote its pages for their person, the digest the edge admitted, held to it alike; NULL where no host wrote them.
    zone: integer("zone"), // The speaker's zone a memory said that is no copy was written in, in minutes east of UTC (DOCUMENT_ZONES): its first stage writes it as the version's, its day read in it (core.documents.stated_day). NULL where its write named none, and for a version of pages, an item, a memory written as a document or a copy, whose day no zone moves (maskedIngest.ts).
}, (t) => [
    primaryKey({ name: "document_receipts_pk", columns: [t.projectId, t.documentId, t.version] }), // One row a version of a document; leads document_receipts_document_fk.
    foreignKey({
        name: "document_receipts_document_fk",
        columns: [t.projectId, t.documentId],
        foreignColumns: [documents.projectId, documents.documentId],
    }).onDelete('cascade'), // The document's row, which the route writes in the same statement: its erasure, a Space's and a project's, takes its receipts.
    uniqueIndex("document_receipts_version_id_uq").on(t.projectId, t.documentId, t.versionId).where(sql`${t.versionId} IS NOT NULL`), // A version sent whole received once: every page of it finds it by its id.
    check("document_receipts_version_chk", sql`version >= 1 AND (version_id IS NULL OR version_id ~ '^[a-f0-9]{32}$') AND (version_id IS NOT NULL OR complete)`), // A number from 1; a version's id of its form; a version of no id -- a page sent alone, a memory's, an item's -- complete from its receipt.
    check("document_receipts_pages_chk", sql`pages ~ '^[1-9][0-9]*(-[1-9][0-9]*)?(,[1-9][0-9]*(-[1-9][0-9]*)?)*$'`), // Runs of pages, each a page or two joined by a hyphen, separated by commas: the runs' order and their gaps are the writer's, parsePageList's spelling.
    check("document_receipts_writing_chk", sql.raw(`speaker IN ${quoted(DOCUMENT_SPEAKERS)} AND source IN ${quoted(DOCUMENT_SOURCES)} AND (host IS NULL OR host ~ '^[a-f0-9]{64}$') AND ${zoneWithin('zone')}`)), // DOCUMENT_SPEAKERS and DOCUMENT_SOURCES, written from them; a host a digest; a zone within DOCUMENT_ZONES.
]);

/**
 * A version sent whole every later page of which is overtaken, whatever its ticket: one its document overtook, its first page admitted with a
 * ticket below the document's newest received version's, so that it is never received; or one a page sent alone closed short of its last
 * page, its receipt complete with what it had. Written by the route alone, on the document's row's lock; its document's erasure takes it.
 */
export const overtakenVersions = core.table("overtaken_versions", {
    projectId: holds('id', text("project_id")).notNull(), // Of the key, and of the FK to the document's row.
    documentId: holds('id', text("document_id")).notNull(), // The document, by the core's id.
    versionId: holds('id', text("version_id")).notNull(), // The client's id of the version overtaken (packages/masker-wire, DOCUMENT_VERSION).
}, (t) => [
    primaryKey({ name: "overtaken_versions_pk", columns: [t.projectId, t.documentId, t.versionId] }), // A version once; leads overtaken_versions_document_fk.
    foreignKey({
        name: "overtaken_versions_document_fk",
        columns: [t.projectId, t.documentId],
        foreignColumns: [documents.projectId, documents.documentId],
    }).onDelete('cascade'), // The document's row: its erasure, a Space's and a project's take it.
    check("overtaken_versions_version_id_chk", sql`version_id ~ '^[a-f0-9]{32}$'`), // A version's id of its form.
]);

/**
 * A page of a document: the newest version sent whole received on it, by which the route counts each page of the open version once
 * (core.documents.open_pages); and the write of it the newest first stage committed, empty or not, or retired, which no older write of the
 * page replaces (stageOne.ts, compose). Written by the route and by a first stage, each on the document's row's lock.
 */
export const receivedPages = core.table("received_pages", {
    projectId: holds('id', text("project_id")).notNull(), // Of the key, and of the FK to the document's row, whose erasure takes it.
    documentId: holds('id', text("document_id")).notNull(), // The document, by the core's id.
    pageNumber: integer("page_number").notNull(), // The page, from 1, as its provenance names it.
    version: integer("version").notNull(), // The newest version sent whole a page of which was received on this page, its number (core.document_receipts.version); 0 where none was: a page sent alone, a memory's or an item's, which counts nothing.
    writeVersion: integer("write_version"), // The version of the page's write the newest first stage committed -- a page it took, empty or not --, or that stage's own where it retired the page outside its list; null until a first stage commits the page.
    writeTicket: bigint("write_ticket", { mode: 'number' }), // That write's receipt's ticket (core.receipt_tickets), of a retirement the newest the stage took: a write of the page older than it -- of an older version, or of its version and a lower ticket -- never replaces what it committed.
}, (t) => [
    primaryKey({ name: "received_pages_pk", columns: [t.projectId, t.documentId, t.pageNumber] }), // One row a page of a document; leads received_pages_document_fk.
    foreignKey({
        name: "received_pages_document_fk",
        columns: [t.projectId, t.documentId],
        foreignColumns: [documents.projectId, documents.documentId],
    }).onDelete('cascade'), // The document's row, which its writers lock first: its erasure takes its pages.
    check("received_pages_chk", sql`page_number >= 1 AND version >= 0 AND (write_version IS NULL) = (write_ticket IS NULL) AND (write_version IS NULL OR (write_version >= 1 AND write_ticket >= 1)) AND (version >= 1 OR write_version IS NOT NULL)`), // A page; a version received or none; a committed write's version and ticket, each from 1, both or neither; a row of one or the other.
]);

/**
 * A passage of a document's version, cut on its structure (cut.ts), with the handles an erasure finds it by; of the version a reader
 * sees, by a key deferred to the commit, so that a first stage replaces the version before whole. Read through its document
 * (readRule.ts); its words and its vector are in its Space's partition of core.passage_lexicon, beside its document's read facts.
 */
export const passages = core.table("passages", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key and of the key to the document.
    documentId: holds('id', text("document_id")).notNull(), // The document it is of.
    version: integer("version").notNull(), // The version of the document it is of: the one a reader sees, by passages_version_fk (services/core/db/deferred-foreign-keys.json).
    ordinal: integer("ordinal").notNull(), // Its place in the document, from 1.
    page: integer("page").notNull(), // The page it is on, from 1.
    text: holds('written', text("text")).notNull(), // The masked text.
    isTable: boolean("is_table").notNull(), // Whether it is a table, whose lines are its table lines.
    tags: holds('person', text("tags").array()).notNull().default(sql`'{}'::text[]`), // The identities the text names, Tier 1 and 2 tags, each once: what an erasure finds it by.
    erasureKeys: holds('person', text("erasure_keys").array()).notNull().default(sql`'{}'::text[]`), // The erasure keys of the names the text holds in clear (ek1_), each once: the masker's.
    pieceKeys: holds('person', text("piece_keys").array()).notNull().default(sql`'{}'::text[]`), // The keys of the words of those names (ec1_), each once: an erasure's candidates.
    valueSubjects: holds('person', jsonb("value_subjects")), // Who each Tier 3 value of the text belongs to (core.value_subjects_ok); NULL when nobody attributed them.
    mentionLookup: holds('person', jsonb("mention_lookup")).notNull().default(sql`'[]'::jsonb`), // The partial names' lookup pairs of the persons the text names, under each one's winning type, a person: its key (ml1_), the person's tag and the name's component, first or surname (core.mention_lookup_ok). Replaced and erased with the passage.
    personalTags: holds('person', text("personal_tags").array()).notNull().default(sql`'{}'::text[]`), // The Tier 3 values of the text the masker marked a person's by their category, each once: no attribution makes one nobody's. An erasure takes out those it redacts.
    copiedFrom: holds('person', text("copied_from").array()).notNull().default(sql`'{}'::text[]`), // The values of other writes its text's values copy, a fact's (subjects.ts, writtenCopies), each once by its tag there: an erasure that takes one finds the passage by it.
    copiedAs: holds('person', text("copied_as").array()).notNull().default(sql`'{}'::text[]`), // Each of copied_from as its text's own Tier 3 tag, in its order: the copy that erasure writes [REDACTED], whatever the text names.
    tier3Ns: holds('id', text("tier3_ns")), // The namespace of the page's write the passage was masked in (core.tier3_namespaces): its Tier 3 forms are in that write's dictionary, which the erasure's runner reseals without her forms; NULL where no write names one. FK to tier3_namespaces, deferred (passages_tier3_ns_fk).
    spaceKey: holds('key', text("space_key")).notNull(), // Its document's Space's key, which the first stage writes and passages_version_fk holds to the document's: what its words' key names it by.
}, (t) => [
    primaryKey({ name: "passages_pk", columns: [t.projectId, t.documentId, t.ordinal] }), // One row a place in the document; its version is the document's.
    uniqueIndex("passages_space_uq").on(t.spaceKey, t.projectId, t.documentId, t.ordinal), // The target of passage_lexicon_passage_fk, whose cascade names the Space's partition alone.
    index("passages_version_idx").on(t.projectId, t.documentId, t.version), // Leads passages_version_fk: a version's replacement and the document's delete find its passages.
    // passages_tier3_ns_fk, a page's write not retired from under its passages, is deferred (deferred-foreign-keys.json), as memories_tier3_ns_fk.
    index("passages_tier3_ns_idx").on(t.projectId, t.tier3Ns), // Leads passages_tier3_ns_fk; whether a passage still names a write's dictionary, when its namespace is retired.
    index("passages_tags_idx").using('gin', t.tags).where(sql`pg_catalog.cardinality(${t.tags}) > 0`), // An erasure, and the search for an identity, find a passage by a tag it names.
    index("passages_erasure_keys_idx").using('gin', t.erasureKeys).where(sql`pg_catalog.cardinality(${t.erasureKeys}) > 0`), // An erasure finds a passage by a name it holds in clear.
    index("passages_piece_keys_idx").using('gin', t.pieceKeys).where(sql`pg_catalog.cardinality(${t.pieceKeys}) > 0`), // An erasure's candidates: a passage holding a word of the name.
    index("passages_copied_from_idx").using('gin', t.copiedFrom).where(sql`pg_catalog.cardinality(${t.copiedFrom}) > 0`), // An erasure finds a passage by a value of another write it copies.
    check("passages_place_chk", sql`version >= 1 AND ordinal >= 1 AND page >= 1`), // A version, a place and a page, each from 1.
    check("passages_text_chk", sql.raw(`${erasableLength('text')} BETWEEN 1 AND 20000`)), // A passage holds text, and is a passage: far under a page's bound. By the erasure's measure (columns.ts, erasableLength), since an erasure rewrites it.
    check("passages_handles_chk", sql`${handlesIn('tags', IDENTITY_TAG)} AND ${handlesIn('erasure_keys', ERASURE_KEY)} AND ${handlesIn('piece_keys', PIECE_KEY)}`), // Each list a set of its own kind of handle, by its grammar.
    check("passages_value_subjects_chk", attributionOf()), // The attribution's form, its subjects persons the row names (attributionOf).
    check("passages_mention_lookup_chk", sql`core.mention_lookup_ok(mention_lookup, tags)`), // The lookup pairs' form, each pair's person among the tags (core.mention_lookup_ok).
    check("passages_personal_tags_chk", handlesIn('personal_tags', TIER3_TAG)), // A set of Tier 3 tags, by their grammar (TIER3_TAG).
    check("passages_copies_chk", sql`${handlesIn('copied_from', TIER3_TAG)} AND ${handlesIn('copied_as', TIER3_TAG)} AND pg_catalog.cardinality(copied_from) = pg_catalog.cardinality(copied_as)`), // Two sets of Tier 3 tags by their grammar, as many in each: a value copied and its copy at one place.
    check("passages_tier3_ns_chk", sql`tier3_ns IS NULL OR tier3_ns ~ '^[0-9a-f]{16}$'`), // A namespace's 16 lowercase hex, or none.
    check("passages_tags_hold_chk", tagsHeld(['text'])), // Every identity the text names, held by the tags (tagsHeld).
    listCheck(t.tags), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.erasureKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.pieceKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.personalTags), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.copiedFrom), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.copiedAs), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * A line of a table of a document, the census: each line of each table or written as cells in running
 * text, by its address -- document, table, line --, its cells as the cutter split them, so that a table reads as rows complete with no model.
 * Its cells are its passage's text: found, read and erased through the passage, and deleted with it.
 */
export const tableLines = core.table("table_lines", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key and of the key to the passage.
    documentId: holds('id', text("document_id")).notNull(), // The document it is of.
    tableNo: integer("table_no").notNull(), // The table of the document it is a line of, from 1: a table cut across passages keeps its number.
    lineNo: integer("line_no").notNull(), // Its line in the table, from 1; the first is the row the columns are named by, where the table has one.
    page: integer("page").notNull(), // The page it is on, from 1.
    ordinal: integer("ordinal").notNull(), // The passage that holds it.
    cells: holds('written', text("cells").array()).notNull(), // Its cells, masked, in order: a cell may be empty.
}, (t) => [
    primaryKey({ name: "table_lines_pk", columns: [t.projectId, t.documentId, t.tableNo, t.lineNo] }), // A line by its address: (document, table, line).
    foreignKey({
        name: "table_lines_passage_fk",
        columns: [t.projectId, t.documentId, t.ordinal],
        foreignColumns: [passages.projectId, passages.documentId, passages.ordinal],
    }).onDelete('cascade'), // A passage's deletion -- a version replaced, the document deleted -- takes its lines.
    index("table_lines_passage_idx").on(t.projectId, t.documentId, t.ordinal), // Leads table_lines_passage_fk.
    check("table_lines_place_chk", sql`table_no >= 1 AND line_no >= 1 AND page >= 1 AND ordinal >= 1`), // An address and a page, each from 1.
    check("table_lines_cells_chk", sql`pg_catalog.cardinality(cells) BETWEEN 1 AND 200`), // A line has a cell, and a bounded number of them.
    listCheck(t.cells), // One dimension from subscript 1 and no NULL element (lists.ts): an empty cell is the empty string.
]);

/**
 * A passage's words as BM25 reads them (services/core/src/search/lexical.ts) and its vector, in its Space's partition, whose BM25 and HNSW
 * indexes hold that Space's rows alone; with its document's read facts, copied by the first stage, so that the read rule filters each Space's
 * scans. Partitions are made and dropped by services/core/db/space_lexicon.sql, cleaned after an erasure by spaceLexicons.ts.
 */
export const passageLexicon = core.table("passage_lexicon", {
    spaceKey: holds('key', text("space_key")).notNull(), // The partition's key: the MD5, in hex, of the project's id, '/' and the Space's id (lexical.ts, spaceKeyOf).
    projectId: holds('id', text("project_id")).notNull(), // Half of the key to the passage; the read rule's project.
    clusterId: holds('id', text("cluster_id")).notNull(), // The document's Space, the read rule's.
    documentId: holds('id', text("document_id")).notNull(), // The passage's document, whose own id its publication names.
    ordinal: integer("ordinal").notNull(), // The passage, by its place in the document.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The document's writer's namespace, its kind, as documents.owner_kind.
    ownerId: holds('person', text("owner_id")).notNull(), // The namespace's id, as documents.owner_id.
    spacePublication: holds('person', jsonb("space_publication")), // The document's publication to its Space, as documents.space_publication.
    lexicon: holds('written', text("lexicon")).notNull(), // The passage's masked text with each tag one word (lexicalText).
    embeddingModel: holds('closed', text("embedding_model")), // The vector's space, 'provider:model:dimensions', as record_vectors.embedding_model.
    embedding: holds('vector', vector("embedding", { dimensions: EMBEDDING_DIMENSIONS })), // The passage's vector, at the provider's precision; NULL until computed, and again when an erasure rewrites the text.
    source: holds('closed', text("source")), // What the document's version is, as documents.source: what a search's `source` narrows its Space's branch to, before its K.
    withheldAt: timestamp("withheld_at", { withTimezone: true, mode: 'date' }), // Its document's version withheld, as documents.withheld_at, copied by the change of the profile that withholds it: a tombstone to the read rule (passageSearch.ts, LEXICON_READ_COLUMNS).
}, (t) => [
    primaryKey({ name: "passage_lexicon_pk", columns: [t.spaceKey, t.projectId, t.documentId, t.ordinal] }), // A passage once in its Space's partition; leads passage_lexicon_passage_fk there.
    foreignKey({
        name: "passage_lexicon_passage_fk",
        columns: [t.spaceKey, t.projectId, t.documentId, t.ordinal],
        foreignColumns: [passages.spaceKey, passages.projectId, passages.documentId, passages.ordinal],
    }).onDelete('cascade'), // A passage's deletion -- a version replaced, the document deleted -- takes its words: the key names its Space's partition, the one its cascade plans and locks.
    index("passage_lexicon_embedding_hnsw").using('hnsw', sql`(${t.embedding}::${sql.raw(PGVECTOR_SCHEMA)}.halfvec(${sql.raw(String(EMBEDDING_DIMENSIONS))})) ${sql.raw(PGVECTOR_SCHEMA)}.${sql.raw(EMBEDDING_OPS)}`).where(sql`${t.embedding} IS NOT NULL`), // In each partition, a Space's nearest passages and no other Space's: on the halfvec cast, cosine.
    check("passage_lexicon_vector_chk", sql`(embedding IS NULL) = (embedding_model IS NULL)`), // A vector with its space, or neither.
    check("passage_lexicon_source_chk", sql.raw(`source IS NULL OR source IN ${quoted(DOCUMENT_SOURCES)}`)), // DOCUMENT_SOURCES, written from them.
    check("passage_lexicon_space_key_chk", sql`space_key = pg_catalog.md5(project_id || '/' || cluster_id)`), // The key its project and Space give.
    ...ownerChecks('passage_lexicon'), // As core.documents.
]);

/** The tables the DDL partitions, each with its partition key: a Space's partition of each is made with the Space. */
export const PARTITIONED_BY: Readonly<Record<string, string>> = Object.freeze({ passage_lexicon: 'LIST (space_key)', record_vectors: 'LIST (space_key)' });


/**
 * The forms a document writes as one, a name and another of its forms in brackets just after it (`[ORGANIZATION_a] (ADB)`), read from the
 * masked text with no model: candidates the search for an entity gives beside it, never merged into it. Of the version a reader sees,
 * read through its document.
 */
export const writtenAsOne = core.table("written_as_one", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key and of the key to the document.
    documentId: holds('id', text("document_id")).notNull(), // The document that writes the two forms as one.
    version: integer("version").notNull(), // The version it was read from: the one a reader sees, by written_as_one_version_fk (deferred-foreign-keys.json).
    longForm: holds('person', text("long_form")).notNull(), // The name: a tag of a person, an organization or a place.
    shortForm: holds('person', text("short_form")).notNull(), // The form in brackets after it: a tag of the same type, or a short word in capitals left in clear.
}, (t) => [
    primaryKey({ name: "written_as_one_pk", columns: [t.projectId, t.documentId, t.longForm, t.shortForm] }), // A pair once a document.
    index("written_as_one_version_idx").on(t.projectId, t.documentId, t.version), // Leads written_as_one_version_fk.
    index("written_as_one_long_idx").on(t.projectId, t.longForm), // The forms of a name, and an erasure of it as the long form.
    index("written_as_one_short_idx").on(t.projectId, t.shortForm), // ... and as the short one.
    check("written_as_one_forms_chk", sql`version >= 1 AND long_form ~ ${sql.raw(`'${NAME_TAG.pattern}'`)} AND CASE WHEN short_form ~ ${sql.raw(`'${NAME_TAG.pattern}'`)} THEN pg_catalog.left(short_form, -18) = pg_catalog.left(long_form, -18) ELSE pg_catalog.char_length(short_form) BETWEEN 2 AND 10 AND short_form !~ ${sql.raw(`'[${NOT_IN_A_WORD}]'`)} END AND long_form <> short_form`), // Two forms, the first a name's tag, the second a tag of its type -- a tag less its '_', its hex and its bracket is its type -- or a word of 2 to 10 characters with no bracket, space, control, format character or default-ignorable code point (columns.ts, NOT_IN_A_WORD), never the same. Which words look like a short form is the reader's.
]);

/**
 * A memory id in a Space, as the route first admitted a write under it: its writer and what it named, a memory, a page or an item. A write
 * of another family under it is refused, 409 memory_id_taken (services/core/src/repositories/maskedIngest.ts); one digest of the request
 * that bound it, which names no one, lets that request asked again once its job is swept still be that request and no other write.
 */
export const memoryIds = core.table("memory_ids", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the composite FK to clusters, and of the key.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space: a memory id names a row of core.memories in one Space, as memories_pk keys it.
    memoryId: holds('id', text("memory_id")).notNull(), // The client's memory id, 32 lowercase hex, as core.memories.memory_id.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The writer of the first write admitted under it, its namespace's kind, as memories.owner_kind.
    ownerId: holds('person', text("owner_id")).notNull(), // The namespace's id, as memories.owner_id: another writer's write under the id is refused.
    slotKind: holds('closed', text("slot_kind")).notNull(), // What that write named: 'memory', no source; 'page'; 'item', a connector item. The route's.
    admittedOrder: integer("admitted_order").notNull(), // The writes the route admitted under the id, counted from 1: of a memory, its writes' order of admission; of a page's or an item's, 1. The route's.
    requestDigest: holds('digest', text("request_digest")), // The request that bound the id: the SHA-256, in hex, of who sent it, its key's digest and its fingerprint, as its job's row holds them (maskedIngest.ts). The route's; none on a row no route wrote.
    conversationId: holds('id', text("conversation_id")), // A fact's: the conversation whose turn remembered it, the reserved id bound to it; none for any other write.
    turnMessage: holds('id', text("turn_message")), // A fact's: the turn that remembered it, its own id in its conversation; with conversation_id, or neither.
    publishedFrom: holds('id', text("published_from")), // A fact written again, published, by its asker's gesture: the private fact it publishes, of this Space; none for any other.
    publishedByKind: holds('closed', text("published_by_kind")), // And the credential that published it: 'subject' or 'api_key', with published_by_id, as a turn's actor is named.
    publishedById: holds('person', text("published_by_id")), // The subject, or the key's lineage, whose gesture published it.
}, (t) => [
    primaryKey({ name: "memory_ids_pk", columns: [t.projectId, t.clusterId, t.memoryId] }), // One row a memory id in a Space; leads memory_ids_cluster_fk.
    foreignKey({
        name: "memory_ids_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erasure, and through it its project's, takes its memory ids.
    index("memory_ids_writer_idx").on(t.projectId, t.ownerKind, t.ownerId), // A writer's ids, which her account's erasure and an end user's deletion take: the primary key leads by the Space.
    ...ownerChecks('memory_ids'), // As core.documents.
    check("memory_ids_memory_id_chk", sql`memory_id ~ '^[a-f0-9]{32}$'`), // The contract's MEMORY_ID.
    check("memory_ids_order_chk", sql`slot_kind IN ('memory','page','item') AND admitted_order >= 1 AND (slot_kind = 'memory' OR admitted_order = 1)`), // What it named; an order given; a page's or an item's id one write's, never a slot of its own.
    check("memory_ids_request_chk", sql`request_digest IS NULL OR request_digest ~ '^[a-f0-9]{64}$'`), // A SHA-256 in lowercase hex.
    check("memory_ids_fact_chk", sql.raw(`(conversation_id IS NULL) = (turn_message IS NULL) AND (conversation_id IS NULL OR (conversation_id ~ '${CONVERSATION_ID_FORMAT}'
        AND turn_message ~ '^[0-7][a-f0-9]{31}$' AND memory_id ~ '^[89a-f]' AND slot_kind = 'memory'))`)), // A fact's id of the core's reserved form, bound to a turn of the client's.
    check("memory_ids_published_chk", sql.raw(`(published_from IS NULL) = (published_by_kind IS NULL) AND (published_from IS NULL) = (published_by_id IS NULL)
        AND (published_from IS NULL OR (conversation_id IS NOT NULL AND published_from ~ '^[89a-f][0-9a-f]{31}$' AND published_from <> memory_id))`)), // A copy's source, a fact's other id, and who published it, the three together, on a fact alone.
    check("memory_ids_published_by_kind_chk", actorKindIn('published_by_kind', CONVERSATION_ACTOR_KINDS)), // A turn's actor kinds (CONVERSATION_ACTOR_KINDS), written from them.
    check("memory_ids_published_by_chk", sql`published_by_kind IS NULL OR (published_by_kind <> 'subject' OR ${notBlank('published_by_id')}) AND (published_by_kind <> 'api_key' OR ${sql.raw(`published_by_id ~ '^${KEY_ID}$'`)})`), // A subject not blank, a key's lineage of a key's id's form.
    uniqueIndex("memory_ids_published_from_uq").on(t.projectId, t.clusterId, t.publishedFrom).where(sql`published_from IS NOT NULL`), // One copy a private fact: a second gesture is refused at its write, and a turn finds the copy by key.
    index("memory_ids_fact_idx").on(t.projectId, t.clusterId, t.conversationId, t.turnMessage).where(sql`conversation_id IS NOT NULL`), // A conversation's facts, and a turn's, which their deletion takes.
]);

export const memories = core.table("memories", {
    projectId: holds('id', text("project_id")).notNull(), // PK part + FK: the tenant gate of every read.
    clusterId: holds('id', text("cluster_id")).notNull(), // PK part + FK. Read over a multi-Space scope as cluster_id = ANY($2).
    memoryId: holds('id', text("memory_id")).notNull(), // PK part. text with CHECK hex32, NOT uuid: the 32 chars bind verbatim into the crypto AAD extension; unique only within a cluster.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The namespace's kind: 'subject' for a session's writer, 'app' or 'app_end_user' for an API key's (packages/kernel-authorization/src/memoryRead.ts). The read rule compares it with owner_id, so an app's row is never a subject's of the same text.
    ownerId: holds('person', text("owner_id")).notNull(), // The namespace's id: a subject, an app's id, or an app's id and its end user's; deliberately NO FK to users. Queried ==.
    memoryType: holds('written', text("memory_type")), // Nullable ONLY for a claim tombstone's row; every readable row has it, per the live-row check.
    content: holds('written', text("content")), // Masked body text.
    entityAnchors: holds('person', text("entity_anchors").array()), // Graph/relational anchors: the request's, each once (services/core/src/ingest/contract.ts, normalise).
    spacePublication: holds('person', jsonb("space_publication")), // The row's publication to its Space, naming the row's own id, as the read rule parses it, strict, of 7 fields (packages/kernel-authorization/src/memoryRead.ts); a read of the published rows asks that it parse and name the row (readRule.ts, publishedInItsSpace).
    source: holds('closed', text("source")), // What its document's version is, as documents.source, copied by its stage 3: what a read's `source` narrows to. NULL with no document.
    tier3Ns: holds('id', text("tier3_ns")).notNull(), // The namespace of the write that produced the row, every row of it, one with no Tier 3 tag too: its forms to show are in that write's dictionary, which lives while a row names it; a row of no write would hold forms no dictionary shows and no erasure reseals. FK to tier3_namespaces.
    extractedFields: holds('written', jsonb("extracted_fields")).notNull().default(sql`'{}'::jsonb`), // The record's fields, LLM-extracted, keyed by its type's field names.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the row was written.
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'date' }), // The tombstone, the canonical validity marker: a vector hit whose row is tombstoned must be dropped.
    deletedBy: holds('person', text("deleted_by")), // Actor who soft-deleted.
    expireAt: timestamp("expire_at", { withTimezone: true, mode: 'date' }), // The window's purge deadline for a tombstoned row: every writer of ours leaves it NULL (documentStages.ts, a record's row), and no read decides on it, no window being left for it to end.
    deletionClaim: holds('id', text("deletion_claim")), // The single-winner claim id of the two-phase delete.
    withheldAt: timestamp("withheld_at", { withTimezone: true, mode: 'date' }), // Its document's version withheld, as documents.withheld_at, copied by the change of the profile that withholds it: a record of it read by no reader (storeReads.ts, MEMORY_READ_COLUMNS). NULL for a record of none.
    spaceKey: holds('key', text("space_key")).notNull().generatedAlwaysAs(sql`pg_catalog.md5(project_id || '/' || cluster_id)`), // Its Space's key, its partitions' (lexical.ts, spaceKeyOf), computed of the row: what its vector's key names it by.
    // The record's contract, as the ingest by document writes it: its third stage writes them
    // (services/core/src/repositories/documentStages.ts); each is NULL or empty on a row no stage wrote.
    typeVersion: integer("type_version"), // The version of the record's type in the catalog, memory_type its name: the contract it was written under. NULL for a row no stage wrote.
    typeId: holds('id', text("type_id")), // The id of the record's type (record_types.type_id), which its stage 3 writes with its version: the type it was written under, whatever names it later. NULL on a row no stage wrote.
    documentId: holds('id', text("document_id")), // The document the record was extracted from: with its version and the fingerprint of the source its stage read, under memories_source_fk, the net (deferred-foreign-keys.json). NULL for a record of no document.
    documentVersion: integer("document_version"), // The version of that document the record's stage read.
    sourceFingerprint: holds('digest', text("source_fingerprint")), // The fingerprint of the passages that stage read: a record of another source, or of a version replaced since, cannot commit.
    passageOrdinal: integer("passage_ordinal"), // The passage of that document the record rests on: a record of a document cites one, and goes with it.
    evidence: holds('written', text("evidence")), // The exact words of the passage the record rests on, masked.
    evidenceSpan: holds('count', int4range("evidence_span")), // Where the evidence is in its passage's text, in characters, [start,end).
    eventPeriod: holds('written', daterange("event_period")), // When the event the record states happened, or the day it is due by where its type's period is a deadline: an interval, a day, or NULL, unknown -- never the document's period, which its brief has.
    eventPeriodLabel: holds('written', text("event_period_label")), // How the record names that period, masked: with the period or neither.
    unitKey: holds('person', jsonb("unit_key")), // The key of the unit the record states: [its type, its participants' handles each once in code point order, its key fields' values]; one key in two documents is one unit.
    valueSubjects: holds('person', jsonb("value_subjects")), // Who each Tier 3 value of the record belongs to (core.value_subjects_ok); NULL when nobody attributed them.
    tags: holds('person', text("tags").array()).notNull().default(sql`'{}'::text[]`), // The identities the record names, in its fields, its statement, its evidence and its participants' roles, Tier 1 and 2 tags, each once: what an erasure finds it by.
    erasureKeys: holds('person', text("erasure_keys").array()).notNull().default(sql`'{}'::text[]`), // The erasure keys of the names the record holds in clear (ek1_), each once: the masker's.
    pieceKeys: holds('person', text("piece_keys").array()).notNull().default(sql`'{}'::text[]`), // The keys of the words of those names (ec1_), each once: an erasure's candidates.
    erasureMark: bigint("erasure_mark", { mode: 'number' }), // The project's erasure mark the record's stage 3 read before it masked and named in its transition: with its document, version and fingerprint, under memories_source_fk to the document's records_mark. NULL for a row of no document.
    asserts: holds('closed', text("asserts")).notNull().default('states'), // What the record asserts, its stage's mark (RECORD_ASSERTS): a fact as it stands unless its text says it changed, ended, corrects an earlier value or is a proposal.
    recordMac: holds('digest', text("record_mac")), // A typed record's place in its write and the masker's digest of it, `<place>:<digest>` (packages/masker-wire, RecordBinding), by which a source proves its lines; its place alone, `<place>:`, once an erasure rewrote it; NULL for a record a stage extracted.
    markFields: holds('written', jsonb("mark_fields")), // The fields its mark acts on, by its type's names: of an end, those that end, each null, none the whole state; of a correction, each corrected with the wrong value as its text writes it, masked, or null where it names none. NULL for any other mark.
}, (t) => [
    primaryKey({ name: "memories_pk", columns: [t.projectId, t.clusterId, t.memoryId] }),
    uniqueIndex("memories_space_uq").on(t.spaceKey, t.projectId, t.clusterId, t.memoryId), // The target of record_vectors_record_fk, whose cascade names the Space's partition alone.
    foreignKey({
        name: "memories_passage_fk",
        columns: [t.projectId, t.documentId, t.passageOrdinal],
        foreignColumns: [passages.projectId, passages.documentId, passages.ordinal],
    }).onDelete('cascade'), // A record rests on its passage: the passage's deletion -- its version replaced, its document deleted -- takes it.
    // memories_type_fk and memories_type_id_fk, a record naming a version of a type the catalog holds by its name and by its id, are deferred (deferred-foreign-keys.json).
    index("memories_document_idx").on(t.projectId, t.documentId, t.passageOrdinal).where(sql`${t.documentId} IS NOT NULL`), // The records of a document and of a passage, which their cascades and the net look up: a lookup by a document implies one, so the records of none are kept out of it.
    index("memories_tags_idx").using('gin', t.tags).where(sql`pg_catalog.cardinality(${t.tags}) > 0`), // An erasure, and the search for an identity, find a record by a tag it names.
    index("memories_erasure_keys_idx").using('gin', t.erasureKeys).where(sql`pg_catalog.cardinality(${t.erasureKeys}) > 0`), // An erasure finds a record by a name it holds in clear.
    index("memories_piece_keys_idx").using('gin', t.pieceKeys).where(sql`pg_catalog.cardinality(${t.pieceKeys}) > 0`), // An erasure's candidates: a record holding a word of the name.
    index("memories_unit_words_idx").on(t.projectId, t.typeId, sql`pg_catalog.md5(pg_catalog.regexp_replace(((${t.unitKey}) -> 2)::pg_catalog.text, ${sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`)}, '[]', 'g'))`).where(sql`${t.unitKey} IS NOT NULL`), // A unit's statements by its type and its key's words, each identity in them a place: the read of what holds forms a unit of the words with their places and the classes' roots that fill them at the request's generation (storeReads.ts, unitWords), the key recomposed in place and never copied; the type's id leading, a type's units read in its order. A digest, since words an erasure rewrites may grow past what an index entry holds.
    check("memories_document_chk", sql`num_nulls(document_id, document_version, source_fingerprint, passage_ordinal, erasure_mark) IN (0, 5) AND (document_id IS NULL OR (document_id ~ '^doc_[a-f0-9]{32}$' AND document_version >= 1 AND source_fingerprint ~ '^[a-f0-9]{64}$' AND passage_ordinal >= 1 AND erasure_mark >= 0 AND type_version IS NOT NULL))`), // A record of a document names its version, its source, its passage and its stage's erasure mark, all five, and the version of its type, under which memories_type_fk checks it; one of none names no document.
    check("memories_evidence_chk", sql.raw(`(evidence IS NULL OR (passage_ordinal IS NOT NULL AND ${erasableLength('evidence')} BETWEEN 1 AND 2000)) AND (evidence_span IS NULL OR (evidence IS NOT NULL AND NOT pg_catalog.isempty(evidence_span) AND NOT pg_catalog.lower_inf(evidence_span) AND NOT pg_catalog.upper_inf(evidence_span) AND pg_catalog.lower(evidence_span) >= 0 AND pg_catalog.upper(evidence_span) - pg_catalog.lower(evidence_span) = char_length(evidence)))`)), // The evidence is words of its passage, of 1 to 2,000 characters by the erasure's measure (columns.ts, erasableLength), since an erasure rewrites it; and its span the stretch of the passage's text they are: as many characters as the evidence, counted as they are.
    check("memories_event_period_chk", periodWithLabel('event_period', 'event_period_label')), // A period with its label or neither (periodWithLabel).
    check("memories_record_mac_chk", sql`record_mac IS NULL OR (type_version IS NOT NULL AND record_mac ~ '^(0|[1-9][0-9]{0,2}):([A-Za-z0-9_-]{43})?$')`), // A typed record's place from 0 and its digest of 32 bytes, or its place alone.
    check("memories_type_version_chk", sql`(type_version IS NULL OR type_version >= 1) AND (type_version IS NULL OR document_id IS NOT NULL) AND (type_id IS NULL OR (type_version IS NOT NULL AND type_id ~ '^typ_[a-f0-9]{24}$'))`), // A version of the catalog, from 1, on a record of a document alone: a typed record rides on its document, the one its third stage wrote it of; a type's id of its form, only with its version.
    check("memories_source_chk", sql.raw(`source IS NULL OR source IN ${quoted(DOCUMENT_SOURCES)}`)), // DOCUMENT_SOURCES, written from them.
    check("memories_mark_chk", sql.raw(`asserts IN ${quoted(RECORD_ASSERTS)} AND (asserts IN ('ends', 'corrects')) = (mark_fields IS NOT NULL) AND (mark_fields IS NULL OR CASE WHEN pg_catalog.jsonb_typeof(mark_fields) <> 'object' THEN false ELSE NOT pg_catalog.jsonb_path_exists(mark_fields, 'strict $.keyvalue() ? (!(@.key like_regex "^[a-z][a-z0-9_]{0,62}$") || (@.value.type() != "string" && @.value.type() != "null"))') END)`)), // RECORD_ASSERTS, written from them; fields with an end or a correction alone, an object of fields by a field's name of the catalog's form, each a text or null. A CASE, so that another shape is refused rather than an error.
    check("memories_unit_key_chk", sql`unit_key IS NULL OR (type_version IS NOT NULL AND CASE WHEN pg_catalog.jsonb_typeof(unit_key) <> 'array' THEN false WHEN pg_catalog.jsonb_array_length(unit_key) <> 3 THEN false WHEN pg_catalog.jsonb_typeof(unit_key -> 0) <> 'string' OR pg_catalog.jsonb_typeof(unit_key -> 1) <> 'array' OR pg_catalog.jsonb_typeof(unit_key -> 2) <> 'object' THEN false ELSE (unit_key ->> 0) IS NOT DISTINCT FROM memory_type AND (unit_key -> 1) <@ pg_catalog.to_jsonb(pg_catalog.array_cat(tags, erasure_keys)) AND core.ascending_set(unit_key -> 1) AND pg_catalog.jsonb_array_length(pg_catalog.jsonb_path_query_array(unit_key -> 2, 'strict $.keyvalue()')) <= 64 AND NOT pg_catalog.jsonb_path_exists(unit_key -> 2, 'strict $.keyvalue() ? (!(@.key like_regex "^[a-z][a-z0-9_]{0,62}$"))') AND ${sql.raw(erasableOctets("(unit_key -> 1)::text || pg_catalog.jsonb_path_query_array(unit_key -> 2, 'strict $.*')::text"))} <= 2048 END)`), // A key of the record's own type, a type of the catalog: [type, participants, fields], each participant an identity the record's handles hold, in their canonical order and each once (core.ascending_set: one unit, one key); the fields at most 64, each by a field's name of the catalog's form; the participants and the fields' values at most 2,048 bytes by the erasure's measure (columns.ts, erasableOctets) -- a key past it refused, never cut. The type and the fields' names are the catalog's, bounded by its format, which an erasure may rename (storeErasure.ts): no measure of the key counts them. A CASE, so that a key of another shape is refused rather than an error, and its type compared as a string: a JSON null or true is no type's name.
    check("memories_handles_chk", sql`${handlesIn('tags', IDENTITY_TAG)} AND ${handlesIn('erasure_keys', ERASURE_KEY)} AND ${handlesIn('piece_keys', PIECE_KEY)}`), // Each list a set of its own kind of handle, by its grammar.
    check("memories_value_subjects_chk", attributionOf()), // The attribution's form, its subjects persons the row names (attributionOf).
    check("memories_tags_hold_chk", tagsHeld(['content', 'evidence', 'event_period_label', 'extracted_fields::text', 'unit_key::text', 'mark_fields::text'], 'document_id IS NULL')), // Every identity a record of a document names in its texts, its fields, its unit key and its mark's wrong values, held by its tags (tagsHeld); a record of no document never asks it, and calls no function.
    foreignKey({
        name: "memories_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's delete takes its memories.
    // memories_tier3_ns_fk, a namespace a row names not retired from under it, is deferred (deferred-foreign-keys.json): a project's
    // cascade takes both in one statement, in an order nothing declared holds.
    index("memories_tier3_ns_idx").on(t.projectId, t.tier3Ns), // Leads memories_tier3_ns_fk; whether a row still names a dictionary, when a replacement or a delete may have taken the last.
    index("memories_cluster_id_idx").on(t.clusterId), // in: the rows of several Spaces, cluster_id = ANY.
    index("memories_created_at_idx").on(t.createdAt), // < <= >= desc: a range of creation, newest first.
    index("memories_deleted_at_idx").on(t.deletedAt), // ==: the rows by their tombstone.
    index("memories_memory_id_idx").on(t.memoryId), // asc desc: a keyset of memory ids, either way.
    index("memories_memory_type_idx").on(t.memoryType), // == in: the rows of a type, or of several.
    index("memories_project_id_idx").on(t.projectId), // ==: a project's rows.
    index("memories_space_publication_idx").on(t.spacePublication), // ==: the rows that carry a publication, space_publication IS NOT NULL.
    index("memories_owner_id_idx").on(t.ownerId), // ==: a writer's own rows, apart from the shared ones.
    check("memories_memory_id_hex32", sql`memory_id ~ '^[a-f0-9]{32}$'`), // 32 lowercase hex: the 32 chars are bound verbatim into the crypto AAD extension.
    ...ownerChecks('memories'),
    check("memories_live_row_identified", sql`deleted_at IS NOT NULL OR (created_at IS NOT NULL AND memory_type IS NOT NULL)`), // A row not tombstoned has its instant and its type: every row a read can return has both, and only a tombstoned row may lack them.
    check("memories_claim_requires_tombstone", sql`deletion_claim IS NULL OR deleted_at IS NOT NULL`), // A deletion's claim is written with its tombstone, in the same write.
    check("memories_expire_requires_tombstone", sql`expire_at IS NULL OR deleted_at IS NOT NULL`), // An expiry only on a tombstoned row, which the read rule leans on to read no expire_at (packages/kernel-authorization/src/memoryRead.ts); every writer of ours writes NULL there (expire_at's note).
    listCheck(t.entityAnchors), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.tags), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.erasureKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.pieceKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * A record's vector in its Space's partition, whose HNSW index holds that Space's records alone: a Space's scan is joined to each record's
 * own row, the read rule on the record's facts as they are (storeReads.ts, searchRecords), so that no fact is copied here. One row a record,
 * its vector NULL once an erasure rewrote the record; made and dropped with its Space (space_lexicon.sql).
 */
export const recordVectors = core.table("record_vectors", {
    spaceKey: holds('key', text("space_key")).notNull(), // The partition's key and its name's: the MD5, in hex, of the project's id, '/' and the Space's id (lexical.ts, spaceKeyOf).
    projectId: holds('id', text("project_id")).notNull(), // Half of the key to the record; the read rule's project.
    clusterId: holds('id', text("cluster_id")).notNull(), // The record's Space, the read rule's.
    memoryId: holds('id', text("memory_id")).notNull(), // The record's id in its Space.
    embeddingModel: holds('closed', text("embedding_model")), // The vector's space, 'provider:model:dimensions': a search names one, and compares no vector of another.
    embedding: holds('vector', vector("embedding", { dimensions: EMBEDDING_DIMENSIONS })), // The vector of the record's statement and fields, at the provider's precision; NULL once an erasure rewrote either.
}, (t) => [
    primaryKey({ name: "record_vectors_pk", columns: [t.spaceKey, t.projectId, t.clusterId, t.memoryId] }), // A record once in its Space's partition; leads record_vectors_record_fk there.
    foreignKey({
        name: "record_vectors_record_fk",
        columns: [t.spaceKey, t.projectId, t.clusterId, t.memoryId],
        foreignColumns: [memories.spaceKey, memories.projectId, memories.clusterId, memories.memoryId],
    }).onDelete('cascade'), // A record's deletion -- with its passage, by an erasure -- takes its vector: the key names its Space's partition, the one its cascade plans and locks.
    index("record_vectors_embedding_hnsw").using('hnsw', sql`(${t.embedding}::${sql.raw(PGVECTOR_SCHEMA)}.halfvec(${sql.raw(String(EMBEDDING_DIMENSIONS))})) ${sql.raw(PGVECTOR_SCHEMA)}.${sql.raw(EMBEDDING_OPS)}`).where(sql`${t.embedding} IS NOT NULL`), // In each partition, a Space's nearest records and no other Space's: on the halfvec cast, cosine.
    check("record_vectors_space_key_chk", sql`space_key = pg_catalog.md5(project_id || '/' || cluster_id)`), // The key its project and Space give.
    check("record_vectors_vector_chk", sql`(embedding IS NULL) = (embedding_model IS NULL)`), // A vector with its space, or neither.
]);

/**
 * A participant of a record: an identity taking part in the fact it states, never one a free text only mentions, with its role and period,
 * written once whatever the extraction's form, so that the graph, the filter by role and the unit's key read one form; a person left in
 * clear by her erasure key. Read through its record.
 */
export const recordParticipants = core.table("record_participants", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key and of the key to the record.
    clusterId: holds('id', text("cluster_id")).notNull(), // The record's Space.
    memoryId: holds('id', text("memory_id")).notNull(), // The record.
    ordinal: integer("ordinal").notNull(), // The row's place among the record's participant rows, from 1, its writer's: what tells two rows apart. Never the role: an erasure that writes [REDACTED] for two persons can make two roles of one participant one text, and the two rows stay two, each with its period and its label.
    participant: holds('person', text("participant")).notNull(), // The identity: a Tier 1 or 2 tag, or the erasure key of a person a profile left in clear (ek1_).
    role: holds('written', text("role")).notNull(), // The role, masked as the record is: it may name another identity ("spouse of [PERSON_...]"), which the record's tags hold.
    rolePeriod: holds('written', daterange("role_period")), // When the participant held the role: an interval, or NULL, unknown.
    rolePeriodLabel: holds('written', text("role_period_label")), // How the record names that period, masked: with the period or neither.
}, (t) => [
    primaryKey({ name: "record_participants_pk", columns: [t.projectId, t.clusterId, t.memoryId, t.ordinal] }), // A row by its place in its record. Its writer writes an identity in a role once a record; an erasure may leave two rows of one participant with one role, told apart by their places.
    foreignKey({
        name: "record_participants_record_fk",
        columns: [t.projectId, t.clusterId, t.memoryId],
        foreignColumns: [memories.projectId, memories.clusterId, memories.memoryId],
    }).onDelete('cascade'), // A record's deletion -- its passage's, its document's, an erasure of its one person -- takes its participants.
    index("record_participants_participant_idx").on(t.projectId, t.participant), // The records an identity takes part in: the graph's step, and an erasure's.
    check("record_participants_participant_chk", sql`${matchesGrammar('participant', IDENTITY_TAG)} OR ${matchesGrammar('participant', ERASURE_KEY)}`), // An identity's tag (columns.ts, IDENTITY_TAG) or a person's erasure key (ERASURE_KEY), by their grammars.
    check("record_participants_ordinal_chk", sql`ordinal >= 1`), // A place, from 1.
    check("record_participants_role_chk", sql.raw(`${erasableLength('role')} BETWEEN 1 AND 200`)), // A role is a few words, a tag among them: 1 to 200 characters by the erasure's measure (columns.ts, erasableLength), since an erasure rewrites it.
    check("record_participants_period_chk", periodWithLabel('role_period', 'role_period_label')), // A period with its label or neither (periodWithLabel).
]);
