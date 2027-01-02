// masking-registry — part of the schema, which is the source.
// Edit the tables here, then run ./tools/emit-ddl: services/core/db/ddl.sql is their rendering, and gate 15 refuses a DDL
// that is not. The registry is split, so that the core holds no name and opens nothing: an identity is the project's and holds
// no ciphertext, a value is the Space's and holds the canonical alone, a name's kept the project's once its last Space goes, and
// a family's dictionary is once a write, in one or more pieces, under the namespace that write reserved (core.tier3_namespaces,
// core-hierarchy.ts). The core stores each as opaque bytes beside the columns its associated data is rebuilt from, and never
// opens one; an identity's generations, classes and name keys beside them are equalities, never a word.

import { sql } from 'drizzle-orm';
import { bigint, boolean, check, foreignKey, index, integer, primaryKey, smallint, text, timestamp } from 'drizzle-orm/pg-core';
import { ENTITY_CLASSES, ENTITY_TYPES, WORD_KEY, WORD_KEYS_MOST, holds } from './columns.ts';
import { bytea, notBlank } from './columns.ts';
import { clusters, handlesIn, projects, tier3Namespaces } from './core-hierarchy.ts';
import { ARCHIVE_FIXED_BYTES, sealedShape } from './identity-steps.ts';
import { listCheck } from './lists.ts';
import { core } from './schemas.ts';

/** The classes an identity is minted under (services/masker/src/entities.ts holds the masker's copy, read off the wire). */
export { ENTITY_CLASSES } from './columns.ts';

/** The types a tag with an id carries. */
export { ENTITY_TYPES } from './columns.ts';

// The widths below are the wire's (packages/masker-wire/src/blobWidths.ts, derivedBounds.ts), written here because the schema reads no
// module outside its folder (tools/check-ddl): services/core/src/answer/tools.test.ts holds them equal to the wire's.

/** A gbc/1 blob's fixed bytes: what a column of one holds besides its content, read by length alone. */
export const GBC_FIXED_BYTES = 33;

/** A registry value's blob, whatever its canonical: the fixed bytes, a slot's mark (2 bytes) and a canonical's width (1,024). */
export const GBC_VALUE_BYTES = GBC_FIXED_BYTES + 2 + 1024;

/**
 * A kept canonical's row, whatever the canonical: an archive's fixed bytes around its length (4 bytes) and its slot, a registry value's, as a
 * JSON string of base64url, padded to the least power of two that holds them, as every archive's row is (identity-steps.ts, sealedShape).
 */
export const KEPT_CANONICAL_BYTES = ARCHIVE_FIXED_BYTES + 2 ** Math.ceil(Math.log2(4 + 2 + ((GBC_VALUE_BYTES - GBC_FIXED_BYTES) * 4) / 3));

/** The most pieces of one dictionary, derived from a page's bounds (services/masker/src/codec/gbc1.ts, MAX_PIECES). */
export const DICTIONARY_PIECES_MAX = 151;

/** The most bytes of one piece: past it the codec splits a dictionary (services/masker/src/codec/gbc1.ts, DEFAULT_CAP_BYTES). */
export const DICTIONARY_BLOB_MAX_BYTES = 18_000;

const list = (values: readonly string[]) => `(${values.map((v) => `'${v}'`).join(',')})`;

/**
 * An identity of a project: its class, its type, a name's the one that its first whole reading gave (repositories/registryWrite.ts,
 * promotion), and the 256-bit commitment that tells two canonicals whose 64-bit ids collide apart. No ciphertext. The claim in the
 * statement that enqueues a job writes it; the claim and the commit read it, the commit FOR SHARE in the order of the ids.
 */
export const entityIdentity = core.table("entity_identity", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE, the erasure's way.
    entityId: holds('person', text("entity_id")).notNull(), // 16 lowercase hex: the commitment's first 8 bytes, the tag's id.
    entityClass: holds('closed', text("entity_class")).notNull(), // The class in the HMAC's message: every name is 'name', so that a type does not split an identity.
    entityType: holds('closed', text("entity_type")).notNull(), // The winning type, the prefix of its tag: a row written while its name was held in part may carry another (repositories/nameTags.ts).
    commitment: holds('person', text("commitment")).notNull(), // 64 lowercase hex: HMAC-SHA256 under K_tag. Another commitment under one id is a collision: GB001, the request refused whole.
    typeVersion: integer("type_version").notNull().default(1), // From 1, one more where a name held in part takes another type from its first whole reading.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the claim inserted it: the names a page's masking is handed are those its document's pages proposed first, then the project's newest, 2,048 in all; a question's are those the Spaces its asker reads show, the most shown; a chat turn's, the project's newest.
    wordKeys: holds('person', text("word_keys").array()).notNull().default(sql`'{}'::text[]`), // A person's name's words' keys (mw1_, the masker's docs/architecture/formats/tags.md), as the claim that gave its type proposed them, each once: what a question's word is read as the name of, handed with the names of the Spaces its asker reads, a chat turn's with the project's newest. None for another class, or a claim that proposed none.
    partsOnly: boolean("parts_only").notNull().default(false), // A name the masker minted of its parts alone, its whole never read, or read off a card's words alone: no known identity an ingest's masking is handed, until a whole reading of it promotes it and gives it its type; a question's view hands it whatever the mark. Never marked again once whole.
}, (t) => [
    primaryKey({ name: "entity_identity_pk", columns: [t.projectId, t.entityId] }),
    foreignKey({
        name: "entity_identity_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its identities, and its values through them.
    index("entity_identity_known_idx").on(t.projectId, t.createdAt).where(sql`entity_class = 'name' AND NOT parts_only`), // The newest names of a project, read in the first statement of a sealed call: each keeps the registry's saved type; none born of parts alone.
    check("entity_identity_id_format_chk", sql`entity_id ~ '^[0-9a-f]{16}$'`), // 8 bytes in lowercase hex.
    check("entity_identity_class_chk", sql.raw(`entity_class IN ${list(ENTITY_CLASSES)}`)), // ENTITY_CLASSES, written from it.
    check("entity_identity_type_chk", sql.raw(`entity_type IN ${list(ENTITY_TYPES)}`)), // ENTITY_TYPES, written from it.
    check("entity_identity_class_type_chk", sql`(entity_class = 'name') = (entity_type IN ('PERSON','ORGANIZATION','LOCATION')) AND (entity_class <> 'email' OR entity_type = 'EMAIL') AND (entity_class <> 'phone' OR entity_type = 'PHONE') AND (entity_class <> 'identifier' OR entity_type = 'IDENTIFIER') AND (entity_class <> 'domain' OR entity_type = 'DOMAIN')`), // A type of its class (services/masker/src/entities.ts, classOf).
    check("entity_identity_commitment_chk", sql`commitment ~ '^[0-9a-f]{64}$' AND pg_catalog.left(commitment, 16) = entity_id`), // 256 bits, the id its first 8 bytes.
    check("entity_identity_type_version_chk", sql`type_version >= 1`), // From the first claim.
    check("entity_identity_parts_only_chk", sql`NOT parts_only OR entity_class = 'name'`), // Only a name is read of its parts.
    check("entity_identity_word_keys_chk", sql`pg_catalog.cardinality(word_keys) <= ${sql.raw(String(WORD_KEYS_MOST))} AND (pg_catalog.cardinality(word_keys) = 0 OR entity_class = 'name') AND ${handlesIn('word_keys', WORD_KEY)}`), // A name's keys, a set of their grammar's, WORD_KEYS_MOST at most: their count the wire's to hold.
    listCheck(t.wordKeys), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * A generation of a project's identities, published whole: its own row, written in the transaction that writes its classes' rows
 * (core.identity_roots), the newest the current one; none reads 0, every identity its own root.
 */
export const identityGenerations = core.table("identity_generations", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    generation: bigint("generation", { mode: 'number' }).notNull(), // From 1, one more a publication.
    publishedAt: timestamp("published_at", { withTimezone: true, mode: 'date' }).notNull(), // Its statement's, under the project's lock: after the commit before it, so the one two below is no longer current since.
    erasureMark: bigint("erasure_mark", { mode: 'number' }).notNull(), // The project's erasure mark (core.erasure_marks) its writer held FOR SHARE from its first statement to its commit, as a stage's transition names it.
    inputsFingerprint: holds('person', text("inputs_fingerprint")), // Of a step's publication, the SHA-256 of the inputs it computed from, outside the lock, checked again under it; NULL for an operation's, which computes under it.
    runtime: holds('digest', text("runtime")), // The fingerprint of the judge's runtime the generation's scores were read under, 64 hex; NULL where no step computed them.
    state: holds('sealed', bytea("state")), // The step's threshold, scores, types, shapes and pairs of names apart, sealed by the masker (services/masker/src/identity/step.ts, StepState), which an operation computes with; NULL where none.
}, (t) => [
    primaryKey({ name: "identity_generations_pk", columns: [t.projectId, t.generation] }),
    foreignKey({
        name: "identity_generations_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its generations.
    check("identity_generations_generation_chk", sql`generation >= 1`), // A publication's number: 0 is no publication.
    check("identity_generations_erasure_mark_chk", sql`erasure_mark >= 0`), // A mark, from 0.
    check("identity_generations_digests_chk", sql`(inputs_fingerprint IS NULL OR inputs_fingerprint ~ '^[0-9a-f]{64}$') AND (runtime IS NULL OR runtime ~ '^[0-9a-f]{64}$')`), // Two SHA-256s in hex.
    check("identity_generations_state_chk", sql`state IS NULL OR (${sealedShape('state')})`), // A sealed row's shape (identity-steps.ts).
]);

/**
 * An identity of a generation that is not its own root, and its root: a generation's classes as their linked identities alone, so that a
 * generation costs its links and not its project. Read by index, (project, generation, root), at an expansion of a tag to its class's.
 */
export const identityRoots = core.table("identity_roots", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with generation the FK to its generation, with entity_id and root_id to entity_identity.
    generation: bigint("generation", { mode: 'number' }).notNull(), // The generation it is published in.
    entityId: holds('person', text("entity_id")).notNull(), // The identity, not its own root in this generation.
    rootId: holds('person', text("root_id")).notNull(), // Its class's root, its own root in this generation.
}, (t) => [
    primaryKey({ name: "identity_roots_pk", columns: [t.projectId, t.generation, t.entityId] }),
    foreignKey({
        name: "identity_roots_generation_fk",
        columns: [t.projectId, t.generation],
        foreignColumns: [identityGenerations.projectId, identityGenerations.generation],
    }).onDelete('cascade'), // A generation deleted takes its rows.
    foreignKey({
        name: "identity_roots_entity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A row names an identity the registry holds, and goes with it.
    foreignKey({
        name: "identity_roots_root_fk",
        columns: [t.projectId, t.rootId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // Its root too.
    index("identity_roots_root_idx").on(t.projectId, t.generation, t.rootId), // The class of a root in a generation: an expansion's read.
    check("identity_roots_not_its_own_chk", sql`entity_id <> root_id`), // An identity its own root has no row.
]);

/**
 * A generation's name keys (services/masker/src/identity/names.ts): as many a class, each an HMAC the masker made of the generation and
 * a text, and the class's root, published with the generation's classes and deleted with it, with that root or by an erasure of one of
 * the class. Read by its key at the expansion of a question's keys, the root then by its class as a tag's is.
 */
export const identityNames = core.table("identity_names", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with generation the FK to its generation, with entity_id to entity_identity.
    generation: bigint("generation", { mode: 'number' }).notNull(), // The generation it is published in.
    key: holds('person', text("key")).notNull(), // nk1_ and 64 lowercase hex.
    entityId: holds('person', text("entity_id")).notNull(), // The class's root, every row of the class alike.
}, (t) => [
    primaryKey({ name: "identity_names_pk", columns: [t.projectId, t.generation, t.key] }),
    foreignKey({
        name: "identity_names_generation_fk",
        columns: [t.projectId, t.generation],
        foreignColumns: [identityGenerations.projectId, identityGenerations.generation],
    }).onDelete('cascade'), // A generation deleted takes its rows.
    foreignKey({
        name: "identity_names_entity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A row names an identity the registry holds, and goes with it: a person's erasure takes her keys.
    check("identity_names_key_chk", sql`key ~ '^nk1_[0-9a-f]{64}$'`), // An HMAC, never a word.
]);

/**
 * A veto of a project's administrator: two of its identities are not one entity, a pair no class holds, the smaller id first. A veto and
 * a manual link on one pair do not stand together: the newer replaces the other.
 */
export const identityVetoes = core.table("identity_vetoes", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with each id a key to entity_identity ON DELETE CASCADE.
    entityId: holds('person', text("entity_id")).notNull(), // The pair's smaller id.
    otherId: holds('person', text("other_id")).notNull(), // Its other.
    vetoedBy: holds('account', text("vetoed_by")).notNull(), // The administrator who said it, a subject: no FK, so that what they said outlives them.
    vetoedAt: timestamp("vetoed_at", { withTimezone: true, mode: 'date' }).notNull(), // When, the operation's instant.
    inputVersion: bigint("input_version", { mode: 'number' }).notNull(), // The version of the project's inputs it was written at: the generation its operation published.
    unmerge: boolean("unmerge").notNull().default(false), // Whether an unmerge wrote it, at that version, which its removal deletes; a veto said of the pair since clears it.
}, (t) => [
    primaryKey({ name: "identity_vetoes_pk", columns: [t.projectId, t.entityId, t.otherId] }),
    foreignKey({
        name: "identity_vetoes_entity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A deleted identity takes the vetoes that name it.
    foreignKey({
        name: "identity_vetoes_other_fk",
        columns: [t.projectId, t.otherId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // Its other too.
    index("identity_vetoes_other_idx").on(t.projectId, t.otherId), // Leads identity_vetoes_other_fk whole: an identity's deletion finds the vetoes it is the other of.
    check("identity_vetoes_pair_chk", sql`entity_id < other_id`), // One row a pair, the smaller id first.
    check("identity_vetoes_vetoed_by_chk", notBlank('vetoed_by')), // The identity port's own rule for a subject.
    check("identity_vetoes_input_version_chk", sql`input_version >= 1`), // A generation's number.
]);

/**
 * A manual link of a project's administrator: two of its identities are one entity, a union made before any score is read, the smaller
 * id first; across two types it names the class's, which whoever links chooses.
 */
export const identityLinks = core.table("identity_links", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with each id a key to entity_identity ON DELETE CASCADE.
    entityId: holds('person', text("entity_id")).notNull(), // The pair's smaller id.
    otherId: holds('person', text("other_id")).notNull(), // Its other.
    classType: holds('closed', text("class_type")), // The type the link named: across two types the class's, one of the two; within one, none or theirs.
    linkedBy: holds('account', text("linked_by")).notNull(), // The administrator who said it, a subject: no FK, so that what they said outlives them.
    linkedAt: timestamp("linked_at", { withTimezone: true, mode: 'date' }).notNull(), // When, the operation's instant.
    inputVersion: bigint("input_version", { mode: 'number' }).notNull(), // The version of the project's inputs it was written at: the generation its operation published.
}, (t) => [
    primaryKey({ name: "identity_links_pk", columns: [t.projectId, t.entityId, t.otherId] }),
    foreignKey({
        name: "identity_links_entity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A deleted identity takes the links that name it.
    foreignKey({
        name: "identity_links_other_fk",
        columns: [t.projectId, t.otherId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // Its other too.
    index("identity_links_other_idx").on(t.projectId, t.otherId), // Leads identity_links_other_fk whole: an identity's deletion finds the links it is the other of.
    check("identity_links_pair_chk", sql`entity_id < other_id`), // One row a pair, the smaller id first.
    check("identity_links_class_type_chk", sql.raw(`class_type IS NULL OR class_type IN ${list(ENTITY_TYPES)}`)), // ENTITY_TYPES, written from it.
    check("identity_links_linked_by_chk", notBlank('linked_by')), // The identity port's own rule for a subject.
    check("identity_links_input_version_chk", sql`input_version >= 1`), // A generation's number.
]);

/**
 * A writing inside a URL that stands for another identity of its page's write: the masking gave the writing an identity of its own in
 * the place of the name's or the value's, and hands the pair in clear, both identities its write's own.
 */
export const urlWritings = core.table("url_writings", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with ns the FK to its write's namespace, with each id to entity_identity.
    ns: holds('id', text("ns")).notNull(), // The page's write: its namespace's retirement takes its pairs.
    writingId: holds('person', text("writing_id")).notNull(), // The identity the masking gave the writing inside the URL.
    standsFor: holds('person', text("stands_for")).notNull(), // The identity in whose place it stands: a name's, an e-mail's, a phone's, an identifier's or a domain's.
}, (t) => [
    primaryKey({ name: "url_writings_pk", columns: [t.projectId, t.ns, t.writingId, t.standsFor] }),
    foreignKey({
        name: "url_writings_ns_fk",
        columns: [t.projectId, t.ns],
        foreignColumns: [tier3Namespaces.projectId, tier3Namespaces.ns],
    }).onDelete('cascade'), // A write retired, or its Space or project erased, takes its pairs.
    foreignKey({
        name: "url_writings_writing_fk",
        columns: [t.projectId, t.writingId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A deleted identity takes the pairs that name it.
    foreignKey({
        name: "url_writings_stands_for_fk",
        columns: [t.projectId, t.standsFor],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // Its other too.
    index("url_writings_writing_idx").on(t.projectId, t.writingId), // Leads url_writings_writing_fk whole.
    index("url_writings_stands_for_idx").on(t.projectId, t.standsFor), // Leads url_writings_stands_for_fk whole: an erasure's proposal finds the writings of her identities.
    check("url_writings_pair_chk", sql`writing_id ~ '^[0-9a-f]{16}$' AND stands_for ~ '^[0-9a-f]{16}$' AND writing_id <> stands_for`), // Two identities of 16 hex.
]);

/**
 * An identity seen in a page's write, a person's or an identifier's, a domain's, an e-mail's or a phone's: two of one write are seen together,
 * so that a person's erasure proposes what stood beside her name -- candidates, never erased unconfirmed.
 */
export const seenTogether = core.table("seen_together", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with ns the FK to its write's namespace, with entity_id to entity_identity.
    ns: holds('id', text("ns")).notNull(), // The page's write: its namespace's retirement takes its rows.
    entityId: holds('person', text("entity_id")).notNull(), // An identity of the write, of one of the five types.
}, (t) => [
    primaryKey({ name: "seen_together_pk", columns: [t.projectId, t.ns, t.entityId] }),
    foreignKey({
        name: "seen_together_ns_fk",
        columns: [t.projectId, t.ns],
        foreignColumns: [tier3Namespaces.projectId, tier3Namespaces.ns],
    }).onDelete('cascade'), // A write retired, or its Space or project erased, takes its rows.
    foreignKey({
        name: "seen_together_entity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A deleted identity takes its rows.
    index("seen_together_entity_idx").on(t.projectId, t.entityId), // Leads seen_together_entity_fk whole: an erasure's proposal finds the writes of her identities.
    check("seen_together_entity_id_chk", sql`entity_id ~ '^[0-9a-f]{16}$'`), // An identity's id.
]);

/**
 * An entity's canonical in a Space: the canonical alone, under the Space's epoch key, in its AAD the project, the Space,
 * the id, the schema and the epoch. The same for whoever writes it, so a second writer's is dropped by ON CONFLICT, once the
 * commit has verified the identity. The form to show is in the family's dictionary.
 */
export const entityValues = core.table("entity_values", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; with cluster_id the FK to clusters, with entity_id to entity_identity.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space: a value does not leave it.
    entityId: holds('person', text("entity_id")).notNull(), // The identity it is the canonical of.
    ciphertext: holds('sealed', bytea("ciphertext")).notNull(), // A gbc/1 blob of kind 1, opaque to the core; its epoch is in its header.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the commit wrote it.
}, (t) => [
    primaryKey({ name: "entity_values_pk", columns: [t.projectId, t.clusterId, t.entityId] }),
    foreignKey({
        name: "entity_values_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erase takes its values.
    foreignKey({
        name: "entity_values_identity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // A value has its identity, and goes with it.
    index("entity_values_identity_idx").on(t.projectId, t.entityId), // Leads entity_values_identity_fk.
    check("entity_values_ciphertext_chk", sql.raw(`pg_catalog.octet_length(ciphertext) = ${GBC_VALUE_BYTES}`)), // A registry value's width, GBC_VALUE_BYTES, written from it.
]);

/**
 * A name's canonical past the Spaces that held it, while a text of the project holds a key of it: what another Space holds of that name in clear
 * is found at her erasure by keys made of it. A purge writes it, the deletions' runner lets it go, her erasure reads it, no request reads or writes it.
 */
export const entityCanonicals = core.table("entity_canonicals", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; with entity_id the FK to entity_identity.
    entityId: holds('person', text("entity_id")).notNull(), // The name it is the canonical of.
    sealed: holds('sealed', bytea("sealed")), // The canonical under the masker's K_archive, opaque to the core (services/masker/src/identity/archives.ts, sealCanonical): one length, which says nothing of the name; none where no text of the project held a key of it, and no key of it is looked for at her erasure.
    checked: bigint("checked", { mode: 'number' }).notNull(), // The deletions of the project's texts counted when it was kept or last checked (core.identity_steps.deletions): fewer than the count owes it a check.
}, (t) => [
    primaryKey({ name: "entity_canonicals_pk", columns: [t.projectId, t.entityId] }), // One a name, whichever of its Spaces' purges kept it.
    foreignKey({
        name: "entity_canonicals_identity_fk",
        columns: [t.projectId, t.entityId],
        foreignColumns: [entityIdentity.projectId, entityIdentity.entityId],
    }).onDelete('cascade'), // It goes with its identity: at her erasure, and at the project's deletion.
    index("entity_canonicals_kept_idx").on(t.projectId).where(sql`sealed IS NOT NULL`), // The projects that keep a canonical: what the deletions' runner looks at.
    check("entity_canonicals_sealed_chk", sql.raw(`sealed IS NULL OR pg_catalog.octet_length(sealed) = ${KEPT_CANONICAL_BYTES}`)), // A kept canonical's one width, KEPT_CANONICAL_BYTES, written from it.
    check("entity_canonicals_checked_chk", sql`checked >= 0`), // A count.
]);

/**
 * A family's dictionary, once a write: its Tier 3 values and the forms to show of its entities, in 1 to DICTIONARY_PIECES_MAX gbc/1 blobs
 * of kind 2, each bound to its number and to how many there are. Written by an INSERT in the family's statement, which refuses a
 * duplicate and never replaces: the dictionary of an older write stays beside the new one, while a row names it.
 */
export const familyTier3Dictionaries = core.table("family_tier3_dictionaries", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; FK with ns to the namespace, ON DELETE CASCADE: a dictionary goes with its namespace.
    ns: holds('id', text("ns")).notNull(), // The namespace of the write, which the pieces of one dictionary share.
    piece: smallint("piece").notNull(), // Its number, from 1.
    pieceCount: smallint("piece_count").notNull(), // How many there are.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space: part of the associated data, and a Space's erase takes it.
    memoryId: holds('id', text("memory_id")).notNull(), // The family: part of the associated data.
    ciphertext: holds('sealed', bytea("ciphertext")).notNull(), // A gbc/1 blob, opaque to the core.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the commit wrote it.
}, (t) => [
    primaryKey({ name: "family_tier3_dictionaries_pk", columns: [t.projectId, t.ns, t.piece] }), // A family's pieces beside each other; a duplicate refused, never a replacement.
    foreignKey({
        name: "family_tier3_dictionaries_ns_fk",
        columns: [t.projectId, t.ns],
        foreignColumns: [tier3Namespaces.projectId, tier3Namespaces.ns],
    }).onDelete('cascade'), // A dictionary is its namespace's.
    foreignKey({
        name: "family_tier3_dictionaries_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erase takes its dictionaries.
    index("family_tier3_dictionaries_family_idx").on(t.projectId, t.clusterId, t.memoryId), // Leads the cluster's FK; a family's dictionaries, as the rehydration reads them.
    check("family_tier3_dictionaries_piece_chk", sql.raw(`piece BETWEEN 1 AND piece_count AND piece_count <= ${DICTIONARY_PIECES_MAX}`)), // DICTIONARY_PIECES_MAX, written from it.
    check("family_tier3_dictionaries_memory_id_chk", sql`memory_id ~ '^[a-f0-9]{32}$'`), // The family's id, as memories holds it.
    check("family_tier3_dictionaries_ciphertext_chk", sql.raw(`pg_catalog.octet_length(ciphertext) > ${GBC_FIXED_BYTES} AND pg_catalog.octet_length(ciphertext) <= ${DICTIONARY_BLOB_MAX_BYTES}`)), // A piece's bytes past the fixed ones, within DICTIONARY_BLOB_MAX_BYTES, written from it.
]);
