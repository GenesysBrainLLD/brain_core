// The clear vocabulary of a project's stored texts (packages/gbtag, vocabulary.ts): what the masker drops a question's reading on. One row a
// unit the masker answered a vocabulary for -- a page of a document's version, the document's brief, a record, a type's version --, each
// with its owner's key and cascade and its audience, copied at its insert from its owner's row; and the counts, by part of the readers
// they are shown to, each part's generation from one sequence, kept by the database at the commit of the units it counts, so that a
// reader's view sums the parts the read rule gives it. The tables' lessons: services/core/src/repositories/vocabularyStore.test.ts and
// viewVocabulary.test.ts.

import { bigint, boolean, check, foreignKey, index, integer, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { holds, IDENTITY_ID, type ElementGrammar } from './columns.ts';
import { OWNER_KINDS, documents, handlesIn, memories, projects, recordTypes } from './core-hierarchy.ts';
import { listCheck } from './lists.ts';
import { core } from './schemas.ts';

/** An entry of the vocabulary's grammar (packages/gbtag, isVocabularyEntry), as a list's elements hold it: storeHandleColumns.test.ts holds the two equal. */
export const VOCABULARY_ENTRY: ElementGrammar = { pattern: '^[1-3][A-Za-z0-9_-]+$', lengths: '[21,21]' };

/** The most entries and ids one unit holds: one text's at most (packages/masker-wire, MAX_TEXT_ENTRIES), and a write's anchors (MAX_ENTITY_ANCHORS). */
export const UNIT_MOST_ENTRIES = 30_000;
export const UNIT_MOST_IDS = 512;

/**
 * A stored unit's vocabulary: of a document's page (its passages are cut from it) or its brief (page 0), of a record, of a type's version;
 * its entries as the masker's answers carried them, and the ids of the Tier 1 and 2 tags its rows name. Goes with its owner's row.
 */
export const vocabularyUnits = core.table("vocabulary_units", {
    projectId: holds('id', text("project_id")).notNull(), // The project, whose counts count the unit; FK to projects ON DELETE CASCADE.
    documentId: holds('id', text("document_id")), // A page's or a brief's document: FK to documents ON DELETE CASCADE.
    page: integer("page"), // The page of the document's version a reader sees, from 1; 0 the document's brief.
    clusterId: holds('id', text("cluster_id")), // A record's Space and id: FK to memories ON DELETE CASCADE.
    memoryId: holds('id', text("memory_id")),
    typeName: holds('written', text("type_name")), // A created type's name and version: FK to record_types ON DELETE CASCADE.
    typeVersion: integer("type_version"),
    entries: holds('person', text("entries").array()).notNull().default(sql`'{}'::text[]`), // Each phrase's entry its texts show in clear, each once, as the masker answered them.
    ids: holds('person', text("ids").array()).notNull().default(sql`'{}'::text[]`), // The ids of the Tier 1 and 2 tags its rows name, each once: read off the rows' tags.
    uncounted: holds('person', text("uncounted").array()).notNull().default(sql`'{}'::text[]`), // The entries of phrases its texts show that no count counts -- a derived text's kept on its source's word --: with `entries`, the MAC of its texts as a source.
    audienceSpace: holds('id', text("audience_space")), // The Space of its owner's row, copied at the insert; null for a type's version, which the catalog's readers read.
    audienceOwnerKind: holds('closed', text("audience_owner_kind")), // Its owner's row's writer, the namespace's kind and id, copied at the insert.
    audienceOwnerId: holds('person', text("audience_owner_id")),
    audiencePublished: boolean("audience_published"), // Whether the read rule reads its owner's row as published to its Space, evaluated at the insert.
}, (t) => [
    foreignKey({ name: "vocabulary_units_project_fk", columns: [t.projectId], foreignColumns: [projects.projectId] }).onDelete('cascade'), // A project's erasure takes its units.
    foreignKey({
        name: "vocabulary_units_document_fk",
        columns: [t.projectId, t.documentId],
        foreignColumns: [documents.projectId, documents.documentId],
    }).onDelete('cascade'), // A document's delete -- its erasure, its Space's -- takes its pages' and its brief's.
    foreignKey({
        name: "vocabulary_units_record_fk",
        columns: [t.projectId, t.clusterId, t.memoryId],
        foreignColumns: [memories.projectId, memories.clusterId, memories.memoryId],
    }).onDelete('cascade'), // A record's delete -- its passage's, its document's, an erasure's -- takes its unit.
    foreignKey({
        name: "vocabulary_units_type_fk",
        columns: [t.projectId, t.typeName, t.typeVersion],
        foreignColumns: [recordTypes.projectId, recordTypes.typeName, recordTypes.version],
    }).onDelete('cascade'), // A type's version deleted takes its unit.
    uniqueIndex("vocabulary_units_document_uq").on(t.projectId, t.documentId, t.page).where(sql`${t.documentId} IS NOT NULL`), // A page, and the brief, once a document; leads vocabulary_units_document_fk.
    uniqueIndex("vocabulary_units_record_uq").on(t.projectId, t.clusterId, t.memoryId).where(sql`${t.memoryId} IS NOT NULL`), // A record once; leads vocabulary_units_record_fk.
    uniqueIndex("vocabulary_units_type_uq").on(t.projectId, t.typeName, t.typeVersion).where(sql`${t.typeName} IS NOT NULL`), // A type's version once; leads vocabulary_units_type_fk.
    index("vocabulary_units_project_idx").on(t.projectId), // Leads vocabulary_units_project_fk.
    check("vocabulary_units_owner_chk", sql`num_nulls(document_id, memory_id, type_name) = 2 AND num_nulls(document_id, page) IN (0, 2) AND num_nulls(cluster_id, memory_id) IN (0, 2) AND num_nulls(type_name, type_version) IN (0, 2) AND (page IS NULL OR page >= 0) AND (type_version IS NULL OR type_version >= 1)`), // One owner, each of its key's columns given: a page from 1 or the brief, a record, a type's version from 1.
    check("vocabulary_units_entries_chk", sql`${handlesIn('entries', VOCABULARY_ENTRY)} AND pg_catalog.cardinality(entries) <= ${sql.raw(String(UNIT_MOST_ENTRIES))}`), // A set of entries of their grammar, as many as one text holds at most.
    check("vocabulary_units_ids_chk", sql`${handlesIn('ids', IDENTITY_ID)} AND pg_catalog.cardinality(ids) <= ${sql.raw(String(UNIT_MOST_IDS))}`), // A set of ids of their grammar, as many as a write names at most.
    check("vocabulary_units_uncounted_chk", sql`${handlesIn('uncounted', VOCABULARY_ENTRY)} AND pg_catalog.cardinality(uncounted) <= ${sql.raw(String(UNIT_MOST_ENTRIES))}`), // A set of entries, as `entries`.
    listCheck(t.entries), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.ids), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.uncounted), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    check("vocabulary_units_audience_chk", sql`(type_name IS NULL) = (audience_space IS NOT NULL) AND num_nulls(audience_space, audience_owner_kind, audience_owner_id, audience_published) IN (0, 4) AND (memory_id IS NULL OR audience_space = cluster_id)`), // A page's, a brief's or a record's audience whole, a record's in its own Space; a type's none.
    check("vocabulary_units_audience_owner_kind_chk", sql.raw(`audience_owner_kind IN (${OWNER_KINDS.map((kind) => `'${kind}'`).join(',')})`)), // OWNER_KINDS, written from it, as its owner's row's.
]);

/** The kinds of a part of the counts: the catalog's units; a Space's published ones, whoever wrote them; an owner's published, or unpublished, in a Space. */
export const VOCABULARY_PART_KINDS = ['catalog', 'space', 'published', 'unpublished'] as const;

/**
 * The generations of the parts, one sequence for every part of every project, so that no generation is ever met twice: a part made again
 * after its Space was deleted takes a value no part ever held. Of SEQUENCE_FORM, the one form the DDL renders.
 */
export const vocabularyGenerations = core.sequence("vocabulary_generations", { startWith: 1, increment: 1, minValue: 1, maxValue: Number.MAX_SAFE_INTEGER, cache: 1, cycle: false });

/**
 * A part of a project's counts, and its generation: the sequence's value its last counted commit took (core.vocabulary_counted); a part
 * whose last count went is deleted. A reader's view sums its parts, and is read again only where one of their generations moved.
 */
export const vocabularyParts = core.table("vocabulary_parts", {
    projectId: holds('id', text("project_id")).notNull(), // Part of the key; FK to projects ON DELETE CASCADE.
    kind: holds('closed', text("kind")).notNull(), // One of VOCABULARY_PART_KINDS.
    spaceId: holds('id', text("space_id")).notNull(), // The Space of a Space's or an owner's part; '' for the catalog's.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The owner of an owner's part, the namespace's kind and id; '' for the catalog's and a Space's.
    ownerId: holds('person', text("owner_id")).notNull(),
    generation: bigint("generation", { mode: 'number' }).notNull(), // core.vocabulary_generations' value at the last commit that changed its counts.
}, (t) => [
    primaryKey({ name: "vocabulary_parts_pk", columns: [t.projectId, t.kind, t.spaceId, t.ownerKind, t.ownerId] }), // A part once a project; leads vocabulary_parts_project_fk.
    foreignKey({ name: "vocabulary_parts_project_fk", columns: [t.projectId], foreignColumns: [projects.projectId] }).onDelete('cascade'), // A project's erasure takes its parts.
    check("vocabulary_parts_kind_chk", sql.raw(`kind IN (${VOCABULARY_PART_KINDS.map((kind) => `'${kind}'`).join(',')}) AND (kind = 'catalog') = (space_id = '') AND (kind IN ('catalog', 'space')) = (owner_kind = '' AND owner_id = '')`)), // A kind of the list, its Space and owner given where it has them.
    check("vocabulary_parts_owner_kind_chk", sql.raw(`owner_kind IN ('', ${OWNER_KINDS.map((kind) => `'${kind}'`).join(', ')})`)), // None, or one of OWNER_KINDS, written from it.
    check("vocabulary_parts_generation_chk", sql`generation >= 1`), // A value of the sequence, from 1.
]);

/**
 * A project's counts by part: each entry and each id the part's units show, and in how many, from 1; kept at the commit of the units it
 * counts (core.vocabulary_counted), a count that falls to 0 deleted. What a reader's view sums (vocabularySummary.ts).
 */
export const vocabularyCounts = core.table("vocabulary_counts", {
    projectId: holds('id', text("project_id")).notNull(), // With the part's columns, the part's key; FK to vocabulary_parts ON DELETE CASCADE.
    kind: holds('closed', text("kind")).notNull(),
    spaceId: holds('id', text("space_id")).notNull(),
    ownerKind: holds('closed', text("owner_kind")).notNull(),
    ownerId: holds('person', text("owner_id")).notNull(),
    value: holds('person', text("value")).notNull(), // An entry (VOCABULARY_ENTRY) or an id (IDENTITY_ID): two grammars of two lengths, never one value.
    units: integer("units").notNull(), // How many of the part's units show it.
}, (t) => [
    primaryKey({ name: "vocabulary_counts_pk", columns: [t.projectId, t.kind, t.spaceId, t.ownerKind, t.ownerId, t.value] }), // An entry or an id once a part; leads vocabulary_counts_part_fk.
    foreignKey({
        name: "vocabulary_counts_part_fk",
        columns: [t.projectId, t.kind, t.spaceId, t.ownerKind, t.ownerId],
        foreignColumns: [vocabularyParts.projectId, vocabularyParts.kind, vocabularyParts.spaceId, vocabularyParts.ownerKind, vocabularyParts.ownerId],
    }).onDelete('cascade'), // A part deleted, its project's erasure's way, takes its counts.
    check("vocabulary_counts_value_chk", sql`value ~ '^([1-3][A-Za-z0-9_-]{20}|[0-9a-f]{16})$'`), // An entry or an id, by their grammars.
    check("vocabulary_counts_units_chk", sql`units >= 1`), // A unit shows it at least: a count at 0 is no row.
]);
