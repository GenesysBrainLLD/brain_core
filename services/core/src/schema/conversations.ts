// conversations -- part of the schema, which is the source. Edit the tables here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// their rendering. The chat's conversations, each its author's in one Space, their threads, and each Space's deletion counter, which the
// turns of services/core/src/http/conversationRoutes.ts hold.

import { sql } from 'drizzle-orm';
import { bigint, boolean, check, foreignKey, index, integer, jsonb, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { CONVERSATION_ACTOR_KINDS, CONVERSATION_ID_FORMAT, DOCUMENT_VERSION, ERASURE_KEY, FACT_ID, IDENTITY_TAG, KEY_ID, NAMESPACE, PIECE_KEY, TYPE_VERSION, actorKindIn, bytea, erasableLength, holds, notBlank } from './columns.ts';
import { DOCUMENT_SPEAKERS, attributionOf, clusters, handlesIn, ownerChecks, tagsHeld } from './core-hierarchy.ts';
import { listCheck } from './lists.ts';
import { core } from './schemas.ts';

export { CONVERSATION_ACTOR_KINDS } from './columns.ts';

export const conversations = core.table("conversations", {
    projectId: holds('id', text("project_id")).notNull(), // With cluster_id, its Space: FK to core.clusters ON DELETE CASCADE.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space it reads and remembers in, the one its turns name.
    conversationId: holds('id', text("conversation_id")).notNull(), // 'conv_' and 12 bytes of a CSPRNG in lowercase hex, minted at its creation.
    actorKind: holds('closed', text("actor_kind")).notNull(), // Who created it: 'subject', a session's, or 'api_key', a key's (CONVERSATION_ACTOR_KINDS).
    actorId: holds('person', text("actor_id")).notNull(), // The subject its session vouched for, or the lineage of the key that created it, as a job keeps its actor.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The namespace it is its author's in, its kind: the subject's, or the key's app's or its end user's.
    ownerId: holds('person', text("owner_id")).notNull(), // The namespace's id, as the creation's first statement composed it: none but its author reads the conversation.
    creationKeyDigest: holds('digest', text("creation_key_digest")).notNull(), // The SHA-256 of the creation's Idempotency-Key: with the actor, its operation, so that a retry finds this row.
    creationFingerprint: holds('digest', text("creation_fingerprint")).notNull(), // The SHA-256 of what the creation asked: the same key with another body is another request, 422.
    private: boolean("private").notNull(), // Whether every fact its turns remember is kept to its author, none published to the Space's members.
    offRecord: boolean("off_record").notNull(), // Whether its turns remember nothing: the model is offered no tool to, whatever a turn says.
    lastPosition: integer("last_position").notNull().default(0), // The position of its last message, 0 for none: a turn's write takes the two after it, on the row's lock.
    agentText: boolean("agent_text").notNull().default(false), // Whether its thread has shown the model an agent's text: every fact it remembers after it is its asker's alone.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When it was created.
    generation: bigint("generation", { mode: 'number' }).notNull().default(0), // Moved by every retirement of an answer of its thread (walkOf): a turn's write that read another writes nothing.
}, (t) => [
    primaryKey({ name: "conversations_pk", columns: [t.projectId, t.clusterId, t.conversationId] }), // A conversation by its Space and its id; it leads the FK.
    foreignKey({
        name: "conversations_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A conversation is its Space's, and goes with it and its project.
    uniqueIndex("conversations_operation_uq").on(t.actorKind, t.actorId, t.creationKeyDigest), // One conversation an operation of its actor, as a job is one.
    index("conversations_owner_idx").on(t.projectId, t.ownerKind, t.ownerId, t.conversationId), // An author's, which her account's erasure and an end user's deletion take, and her list reads a page of by its ids: the primary key leads by the Space.
    check("conversations_conversation_id_format_chk", sql.raw(`conversation_id ~ '${CONVERSATION_ID_FORMAT}'`)), // The minted form, written from CONVERSATION_ID_FORMAT.
    check("conversations_actor_kind_chk", actorKindIn('actor_kind', CONVERSATION_ACTOR_KINDS)), // CONVERSATION_ACTOR_KINDS, written from it.
    check("conversations_actor_chk", sql`(actor_kind <> 'subject' OR (${notBlank('actor_id')} AND owner_kind = 'subject' AND owner_id = actor_id)) AND (actor_kind <> 'api_key' OR (owner_kind IN ('app','app_end_user') AND ${sql.raw(`actor_id ~ '^${KEY_ID}$'`)}))`), // A subject's conversation is hers, in her own namespace, not blank by trim()'s class; a key's names its lineage and is in its app's, as a job's actor.
    ...ownerChecks('conversations'), // The namespace's kind among the kernel's, and its id of its kind's format.
    check("conversations_creation_chk", sql`creation_key_digest ~ '^[a-f0-9]{64}$' AND creation_fingerprint ~ '^[a-f0-9]{64}$'`), // Two SHA-256, in lowercase hex.
    check("conversations_last_position_chk", sql`last_position >= 0`), // A place, 0 before its first message.
]);

/**
 * A message's role in its thread: a turn, a person's or an agent's words; an answer, the chat's model's; a turn deleted, its tombstone: its id,
 * its key's digest and its place alone, so that its request asked again late is answered gone and nothing is written back.
 */
export const MESSAGE_ROLES = ['turn', 'answer', 'gone'] as const;

/**
 * The longest masked text a thread's message holds, by the erasure's measure: the masker's bound on a content and on a model's text before
 * its masking (packages/masker-wire, MAX_CONTENT_UNITS); a turn its tags make longer is refused before its search, an answer its masking
 * makes longer before its write (services/core/src/http/turnRoute.ts).
 */
export const THREAD_TEXT_MOST = 20_000;

/**
 * A thread's messages, masked as they were written: each turn, as its write's masking holds it, and each answer, as its completion's masking
 * wrote it, with the handles an erasure finds them by. A turn and its answer are written by one statement, the turn's (conversationTurns.ts).
 */
export const conversationMessages = core.table("conversation_messages", {
    projectId: holds('id', text("project_id")).notNull(), // With cluster_id and conversation_id, its conversation: FK ON DELETE CASCADE.
    clusterId: holds('id', text("cluster_id")).notNull(), // Its conversation's Space.
    conversationId: holds('id', text("conversation_id")).notNull(), // Its conversation.
    position: integer("position").notNull(), // Its place in the thread, from 1: a turn, then its answer where it asked for one.
    role: holds('closed', text("role")).notNull(), // 'turn', 'answer' or 'gone' (MESSAGE_ROLES).
    familyId: holds('id', text("family_id")).notNull(), // A turn's own id, the client's memory id its envelope names; an answer's, of the core's reserved form: what its write's dictionary is sealed under.
    speaker: holds('closed', text("speaker")), // A turn's speaker as its credential could declare it (DOCUMENT_SPEAKERS); none on an answer, which the chat's model wrote.
    actorKind: holds('closed', text("actor_kind")), // A turn's actor: 'subject' or 'api_key', with actor_id, as its conversation's creator is named.
    actorId: holds('person', text("actor_id")), // The subject, or the key's lineage, that sent the turn.
    keyDigest: holds('digest', text("idempotency_key_digest")), // The SHA-256 of a turn's Idempotency-Key: with its actor, its operation, unique; a tombstone's, its turn's.
    requestFingerprint: holds('digest', text("request_fingerprint")), // A turn's F, the masker's HMAC under K_idem of what it asked: its key asked again with another is 422.
    text: holds('written', text("text")).notNull(), // Masked: its tags, never a value; a tombstone's empty.
    entries: holds('written', text("entries").array()).notNull().default(sql`'{}'::text[]`), // Its text's vocabulary's entries, as the masker answered them: what a later turn's masking reads it as a source by.
    tags: holds('person', text("tags").array()).notNull().default(sql`'{}'::text[]`), // The identities its text, and an answer's member and memory, name, Tier 1 and 2 tags, each once: what an erasure finds it by.
    erasureKeys: holds('person', text("erasure_keys").array()).notNull().default(sql`'{}'::text[]`), // The erasure keys of the names it holds in clear (ek1_), each once.
    pieceKeys: holds('person', text("piece_keys").array()).notNull().default(sql`'{}'::text[]`), // The keys of the words of those names (ec1_), each once.
    mentionLookup: holds('person', jsonb("mention_lookup")).notNull().default(sql`'[]'::jsonb`), // A turn's: the lookup pairs of the persons it names, as a passage's (core.mention_lookup_ok), a later turn's partial name's anchors.
    valueSubjects: holds('person', jsonb("value_subjects")), // A turn's: who each Tier 3 value its write marked a person's belongs to, as a page's passage holds it (core.value_subjects_ok); NULL where it marked none.
    tier3Ns: holds('id', text("tier3_ns")), // A turn's write's namespace (core.tier3_namespaces, owner kind message), its values' dictionary's; FK deferred.
    shown: holds('id', jsonb("shown")), // A turn's: the rows its reply showed, [document, place, version, score, the copies its fold kept, what displaced it, what stood beside it] each in its order, which its replay reads again.
    answer: holds('written', jsonb("answer")), // What a replay answers, masked as its reply held it: an answer's member and what its turn remembered; a turn of rows, on its own row, what it remembered.
    results: holds('sealed', jsonb("results")), // An answer's: the results its handles name, each sealed by the masker under the Space's epoch (gbc/1, kind 6), its handle, kind, size and families beside it, and the writes and documents' versions its computation read, which a replay hands it on by.
    released: holds('sealed', bytea("released")), // A released answer's: the answer its model wrote shown the marked names, sealed by the masker (gbc/1, kind 7), which the core keeps and cannot read.
    sourceWrites: holds('id', text("source_writes").array()).notNull().default(sql`'{}'::text[]`), // An answer's sources: the namespace of every write its completions were shown -- its turn's, its thread's, its rows' and those of all else its replies showed words of --, each once, as a derived write names its own (tier3_namespaces.sources).
    sourceVersions: holds('id', text("source_versions").array()).notNull().default(sql`'{}'::text[]`), // And each document's version (DOCUMENT_VERSION), each once: those its reads saw of what its completions were shown, which its turn asked again reads again, then the others its replies showed words of or counted a line of (its answer's `versionsSeen` counts the first); a walk of an answer's sources reads both.
    sourceFacts: holds('id', text("source_facts").array()).notNull().default(sql`'{}'::text[]`), // And each fact its thread listed its completions (FACT_ID), each once: found by its id when the fact goes, staged or not.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).default(sql`now()`), // When its turn's write committed; none on a tombstone, which keeps no time.
    sourceTypes: holds('id', text("source_types").array()).notNull().default(sql`'{}'::text[]`), // An answer's each version of the catalog it rests on (TYPE_VERSION), each once: found when a deletion withdraws it or an erasure rewrites it.
}, (t) => [
    primaryKey({ name: "conversation_messages_pk", columns: [t.projectId, t.clusterId, t.conversationId, t.position] }), // A message by its place in its thread; it leads the FK.
    foreignKey({
        name: "conversation_messages_conversation_fk",
        columns: [t.projectId, t.clusterId, t.conversationId],
        foreignColumns: [conversations.projectId, conversations.clusterId, conversations.conversationId],
    }).onDelete('cascade'), // A message is its conversation's.
    uniqueIndex("conversation_messages_family_uq").on(t.projectId, t.clusterId, t.conversationId, t.familyId), // A turn's id once in its conversation, an answer's too.
    uniqueIndex("conversation_messages_operation_uq").on(t.actorKind, t.actorId, t.keyDigest).where(sql`role = 'turn'`), // One turn an operation of its actor.
    index("conversation_messages_tier3_ns_idx").on(t.projectId, t.tier3Ns), // Leads the deferred FK to its write's namespace.
    index("conversation_messages_tags_idx").using('gin', t.tags).where(sql`pg_catalog.cardinality(${t.tags}) > 0`), // An erasure finds a message by a tag it names.
    index("conversation_messages_erasure_keys_idx").using('gin', t.erasureKeys).where(sql`pg_catalog.cardinality(${t.erasureKeys}) > 0`), // And by a name it holds in clear.
    index("conversation_messages_piece_keys_idx").using('gin', t.pieceKeys).where(sql`pg_catalog.cardinality(${t.pieceKeys}) > 0`), // And its candidates, by a word of the name.
    index("conversation_messages_source_writes_idx").using('gin', t.sourceWrites).where(sql`pg_catalog.cardinality(${t.sourceWrites}) > 0`), // A deletion's walk finds the answers resting on a write it takes.
    index("conversation_messages_source_versions_idx").using('gin', t.sourceVersions).where(sql`pg_catalog.cardinality(${t.sourceVersions}) > 0`), // And on a version it takes.
    index("conversation_messages_source_facts_idx").using('gin', t.sourceFacts).where(sql`pg_catalog.cardinality(${t.sourceFacts}) > 0`), // And on a fact it takes.
    index("conversation_messages_source_types_idx").using('gin', t.sourceTypes).where(sql`pg_catalog.cardinality(${t.sourceTypes}) > 0`), // And on a version of the catalog it withdraws or rewrites.
    check("conversation_messages_place_chk", sql`position >= 1`), // A place, from 1.
    check("conversation_messages_role_chk", sql.raw(`role IN ('turn','answer','gone') AND family_id ~ '^[a-f0-9]{32}$' AND (role = 'answer' OR family_id ~ '^[0-7]')
        AND (role <> 'answer' OR family_id ~ '^[89a-f]')`)), // MESSAGE_ROLES; a turn's id, and its tombstone's, of the client's form, an answer's of the core's.
    check("conversation_messages_turn_chk", sql`(role = 'turn') = (speaker IS NOT NULL) AND (role = 'turn') = (actor_kind IS NOT NULL) AND (actor_kind IS NULL) = (actor_id IS NULL)
        AND (role = 'answer') = (idempotency_key_digest IS NULL) AND (role = 'turn') = (tier3_ns IS NOT NULL) AND (role <> 'answer' OR answer IS NOT NULL) AND (role <> 'gone' OR answer IS NULL)
        AND (role = 'turn') = (request_fingerprint IS NOT NULL) AND (role = 'turn') = (shown IS NOT NULL)`), // A turn's speaker, actor, operation, F, write and rows shown; an answer's member; a tombstone's key alone.
    check("conversation_messages_speaker_chk", sql.raw(`speaker IS NULL OR speaker IN (${DOCUMENT_SPEAKERS.map((x) => `'${x}'`).join(',')})`)), // DOCUMENT_SPEAKERS, written from it.
    check("conversation_messages_actor_kind_chk", actorKindIn('actor_kind', CONVERSATION_ACTOR_KINDS)), // CONVERSATION_ACTOR_KINDS, written from it.
    check("conversation_messages_actor_chk", sql`actor_kind IS NULL OR (actor_kind <> 'subject' OR ${notBlank('actor_id')}) AND (actor_kind <> 'api_key' OR ${sql.raw(`actor_id ~ '^${KEY_ID}$'`)})`), // A subject not blank, a key's lineage of a key's id's form.
    check("conversation_messages_key_chk", sql`(idempotency_key_digest IS NULL OR idempotency_key_digest ~ '^[a-f0-9]{64}$')
        AND (request_fingerprint IS NULL OR request_fingerprint ~ '^[a-f0-9]{64}$') AND (shown IS NULL OR pg_catalog.jsonb_typeof(shown) = 'array')`), // A SHA-256 and F in lowercase hex; a list.
    check("conversation_messages_created_at_chk", sql`(role = 'gone') = (created_at IS NULL)`), // A turn's and an answer's instant; a tombstone's none, so that no row says when its turn was deleted.
    check("conversation_messages_text_chk", sql.raw(`(role = 'gone') = (text = '') AND (role = 'gone' OR ${erasableLength('text')} BETWEEN 1 AND ${THREAD_TEXT_MOST})`)), // Not empty, a turn or an answer far under a page's bound, by the erasure's measure; a tombstone's empty.
    check("conversation_messages_handles_chk", sql`${handlesIn('tags', IDENTITY_TAG)} AND ${handlesIn('erasure_keys', ERASURE_KEY)} AND ${handlesIn('piece_keys', PIECE_KEY)}`), // Each list a set of its kind of handle.
    check("conversation_messages_tags_hold_chk", tagsHeld(['text', 'answer::text'])), // Every identity the text and an answer's member and memory name, held by the tags.
    check("conversation_messages_mention_lookup_chk", sql`core.mention_lookup_ok(mention_lookup, tags)`), // The lookup pairs' form, each pair's person among the tags (core.mention_lookup_ok).
    check("conversation_messages_value_subjects_chk", attributionOf()), // The attribution's form, its subjects persons the row names (attributionOf).
    check("conversation_messages_tier3_ns_chk", sql`tier3_ns IS NULL OR tier3_ns ~ '^[0-9a-f]{16}$'`), // A namespace's 16 lowercase hex.
    check("conversation_messages_sources_chk", sql`(role = 'answer' OR (pg_catalog.cardinality(source_writes) = 0 AND pg_catalog.cardinality(source_versions) = 0
        AND pg_catalog.cardinality(source_facts) = 0 AND pg_catalog.cardinality(source_types) = 0)) AND ${handlesIn('source_writes', NAMESPACE)}
        AND ${handlesIn('source_versions', DOCUMENT_VERSION)} AND ${handlesIn('source_facts', FACT_ID)} AND ${handlesIn('source_types', TYPE_VERSION)}`), // An answer's alone: a set of namespaces, of documents' versions, of facts' ids and of the catalog's versions, by their grammars.
    check("conversation_messages_answer_chk", sql`(answer IS NULL OR pg_catalog.jsonb_typeof(answer) = 'object') AND (results IS NULL OR pg_catalog.jsonb_typeof(results) = 'array')
        AND (role = 'answer' OR (results IS NULL AND released IS NULL))`), // An object, the reply's member; a list of results; results and a released answer an answer's alone.
    listCheck(t.entries), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.tags),
    listCheck(t.erasureKeys),
    listCheck(t.pieceKeys),
    listCheck(t.sourceWrites),
    listCheck(t.sourceVersions),
    listCheck(t.sourceFacts),
    listCheck(t.sourceTypes),
]);

/**
 * A Space's deletion counter: its own row, born with the Space at its commit (core.deletion_counter_born), which every deletion of the Space's
 * rows moves first and holds to its commit, and a turn's write holds FOR SHARE NOWAIT and compares with the value its first statement read,
 * so that no answer is written from what a deletion took. Not a column of core.clusters, whose row every write holds FOR SHARE.
 */
export const deletionCounters = core.table("deletion_counters", {
    projectId: holds('id', text("project_id")).notNull(), // With cluster_id, its Space: FK ON DELETE CASCADE.
    clusterId: holds('id', text("cluster_id")).notNull(), // The Space.
    counter: bigint("counter", { mode: 'number' }).notNull().default(0), // How many deletions of the Space's rows committed: from 0, moved by one each.
}, (t) => [
    primaryKey({ name: "deletion_counters_pk", columns: [t.projectId, t.clusterId] }), // One a Space; it leads the FK.
    foreignKey({
        name: "deletion_counters_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // The Space's, and goes with it.
    check("deletion_counters_counter_chk", sql`counter >= 0`), // A count.
]);
