// The census of the writers of a person's rows: every file under services/, packages/, apps/ and tools/, walked as the index walks them
// (tools/indexer/generate.ts, walkRoots), but for what git ignores, read for each write of a row of identities, of values or of a
// document's text, each declared with the barrier that holds it against her erasure. A module is read by the index (index/table_access.jsonl)
// and in its strings and templates (sqlWrites.ts), the reviewed SQL (services/core/db/) in its text, psql's own text there red; each place
// named by gate 13's functionNameOf of every function around it and by the owner of an object's method or a class's field. Another SQL file
// is red, unread; any other file but data and prose is red where it names the schema core or a client of a database, its comments read as the
// rest. What the reader cannot resolve is red unless declared. A suite and a testing/ module are left out by gate 2's rule, where nothing the
// census reads imports, runs or names a testing/ module that writes or reaches one; the rest by name, with its reason, red gone or no longer so;
// a link is red. @lesson -- a writer added and not declared is red in each form, planted and read by the census itself. Out of its reach: SQL
// no text holds whole; a file of data or prose (DATA); a table the index does not see (tools/indexer/tables.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import ts from 'typescript';
import { functionNameOf } from '../db/sql-census.ts';
import { HOLE, sqlWrites, tokens, type SqlWrite, type Unresolved } from './sqlWrites.ts';
import { REPO, SUITES_ALONE, bySuitesAlone, indexRows, kindOf, moduleTexts, tableSymbols, tree, type IndexRow } from './tree.ts';

/** The tables of a person's rows: her identities and their classes, the values and dictionaries sealed under a write's namespace, a document's text in every store, a chat's thread. */
const TABLES = new Set(['entity_identity', 'entity_values', 'entity_canonicals', 'family_tier3_dictionaries', 'tier3_namespaces', 'documents', 'ingest_jobs', 'passages', 'conversation_messages',
    'passage_lexicon', 'table_lines', 'written_as_one', 'memories', 'record_participants', 'record_vectors', 'record_types', 'vocabulary_units',
    'vocabulary_counts', 'vocabulary_parts', 'identity_links', 'identity_vetoes', 'identity_generations', 'identity_roots', 'identity_names', 'url_writings',
    'seen_together', 'identity_operations', 'identity_judgments', 'identity_proposals', 'identity_keys', 'person_requests']);

/** A table of the census as a write names it: of the schema `core`, a Space's partition of the passages' words or the records' vectors its parent. */
const tableOf = (schema: string | null, table: string | null): string | null => {
    const parent = schema === 'core' && table !== null ? table.replace(/^(passage_lexicon|record_vectors)_.+$/, '$1') : null;
    return parent !== null && TABLES.has(parent) ? parent : null;
};

/** What holds a writer against an erasure of the person whose rows it writes: the closed set, each where it lives. */
const BARRIERS = {
    route: { at: ['services/core/src/repositories/maskedIngest.ts'], holds: 'the route\'s statement under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the project\'s erasure mark held FOR SHARE before every row it writes and compared with the page\'s; a page masked under any other mark claims and names nothing, its held job keeping that mark, which its first stage refuses, else the held pages\' horizon or her next erasure ends' },
    turn: { at: ['services/core/src/repositories/maskedIngest.ts'], holds: 'a chat turn\'s write, one statement under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the project\'s erasure mark held FOR SHARE before every row it writes and compared with the one its first statement read before the masking; a turn masked under any other mark writes nothing, the whole turn asked again' },
    stage: { at: ['services/core/src/repositories/documentStages.ts', 'services/core/src/repositories/registryWrite.ts'], holds: 'a stage\'s transaction under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the mark read before the masking, held FOR SHARE and compared in its transition, its first statement but for a third stage\'s types, inserted before it and rolled back with it where the mark moved' },
    erasure: { at: ['services/core/src/repositories/storeErasure.ts', 'services/core/src/repositories/erasureMaterial.ts', 'services/core/src/repositories/identityClasses.ts'], holds: 'the erasure itself: the mark moved first and held to its commit, her documents locked before their rows, a write\'s dictionary held FOR UPDATE while the masker seals it again, her identities after the project\'s lock of identities' },
    counted: { at: ['services/core/db/vocabulary_counted.sql'], holds: 'the transaction of the units it counts, at its commit: a stage\'s, or the erasure\'s' },
    step: { at: ['services/core/src/repositories/identitySteps.ts'], holds: 'a slice\'s transaction under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the mark read with the step\'s inputs in one snapshot, held FOR SHARE and compared in its first statement, before any row it writes; a publication\'s after the project\'s lock of identities too (identityGenerations.ts, markThenLock)' },
    classes: { at: ['services/core/src/repositories/identityInputs.ts', 'services/core/src/repositories/identityGenerations.ts'], holds: 'the classes\' transaction under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the project\'s erasure mark held in its first statement, FOR SHARE, or FOR NO KEY UPDATE where it writes a veto, before the project\'s lock of identities and any input read (identityGenerations.ts, markThenLock), and named by the generation it publishes' },
    request: { at: ['services/core/src/repositories/personRequests.ts'], holds: 'the asking\'s statement under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the project\'s erasure mark held FOR SHARE and compared with the one its snapshot read, so that a request asked while a step of her erasure holds the mark writes nothing, one asked before her erasure\'s identities\' step is cleared by it, and one asked after finds her identity no more' },
    purge: { at: ['services/core/src/repositories/erasureMaterial.ts'], holds: 'a purge\'s keeping of the names a Space held last under the mark\'s rule (sealedIngestFacts.ts, erasureMarkHeld): the mark held alone, in the erasures\' line whole, before the keys of the project\'s texts are read and to its commit, and a canonical written only of a value its last statement deletes, which an erasure committed before the mark was held took' },
    declared: { at: ['services/core/src/repositories/typeDeclarations.ts'], holds: 'a type\'s declaration by an administrator: its names and texts held by the masker in the declaration\'s one call and refused where they name a person or hold a value (services/masker/src/calls/typeMask.ts, type_holds_data), so that its version and its vocabulary\'s unit write nothing of hers' },
    nothing: { at: [], holds: 'nothing of a person written: a row or its content taken away, a job\'s state, lease or outcome, a stage\'s job, a version withheld or closed, a type left to typed writes, or invented rows, nobody\'s' },
} as const;
type Barrier = keyof typeof BARRIERS;

const ROUTE = 'services/core/src/repositories/maskedIngest.ts';
const STAGES = 'services/core/src/repositories/documentStages.ts';
const REGISTRY = 'services/core/src/repositories/registryWrite.ts';
const ERASURE = 'services/core/src/repositories/storeErasure.ts';
const JOBS = 'services/core/src/repositories/ingestJobs.ts';
const DELETIONS = 'services/core/src/repositories/deletions.ts';
const MATERIAL = 'services/core/src/repositories/erasureMaterial.ts';
const WRITER_ROWS = 'services/core/src/repositories/writerRows.ts';

/** Every writer, by its table, its file and the function it writes in, with its barrier. */
const DECLARED: ReadonlyArray<readonly [string, string, string, Barrier]> = [
    ['documents', ROUTE, 'documentRowPart', 'route'],
    ['entity_identity', ROUTE, 'claimPart', 'route'],
    ['ingest_jobs', ROUTE, 'statement', 'route'],
    ['tier3_namespaces', ROUTE, 'statement', 'route'],
    ['conversation_messages', ROUTE, 'turnRowsPart', 'turn'],
    ['entity_values', ROUTE, 'turnRowsPart', 'turn'],
    ['family_tier3_dictionaries', ROUTE, 'turnRowsPart', 'turn'],
    ['tier3_namespaces', ROUTE, 'turnRowsPart', 'turn'],

    ['entity_identity', REGISTRY, 'claimIdentities', 'stage'],
    ['entity_values', REGISTRY, 'registryCtes', 'stage'],
    ['family_tier3_dictionaries', REGISTRY, 'registryCtes', 'stage'],
    ['seen_together', REGISTRY, 'registryCtes', 'stage'],
    ['url_writings', REGISTRY, 'registryCtes', 'stage'],
    ['documents', STAGES, 'StageTransaction.transitionToFirst', 'stage'],
    ['documents', STAGES, 'StageTransaction.transitionToLater', 'stage'],
    ['documents', STAGES, 'StageTransaction.writeBrief', 'stage'],
    ['memories', STAGES, 'StageTransaction.insertRecords>lotOf', 'stage'],
    ['memories', STAGES, 'StageTransaction.replaceVersion', 'stage'],
    ['passage_lexicon', STAGES, 'StageTransaction.insertPassages', 'stage'],
    ['passages', STAGES, 'StageTransaction.attributePassages', 'stage'],
    ['passages', STAGES, 'StageTransaction.insertPassages', 'stage'],
    ['passages', STAGES, 'StageTransaction.replaceVersion', 'stage'],
    ['record_participants', STAGES, 'StageTransaction.insertRecords', 'stage'],
    ['record_types', STAGES, 'StageTransaction.insertTypes', 'stage'],
    ['record_vectors', STAGES, 'StageTransaction.insertRecords', 'stage'],
    ['table_lines', STAGES, 'StageTransaction.insertTableLines', 'stage'],
    ['tier3_namespaces', STAGES, 'StageTransaction.saveDerivedWrite', 'stage'],
    ['vocabulary_units', STAGES, 'StageTransaction.pagesVocabulary', 'stage'],
    ['vocabulary_units', STAGES, 'StageTransaction.recordsVocabulary', 'stage'],
    ['vocabulary_units', STAGES, 'StageTransaction.writeBrief', 'stage'],
    ['written_as_one', STAGES, 'StageTransaction.insertForms', 'stage'],
    ['written_as_one', STAGES, 'StageTransaction.replaceVersion', 'stage'],

    ['conversation_messages', ERASURE, 'erasePersonRows', 'erasure'],
    ['documents', ERASURE, 'erasePersonRows', 'erasure'],
    ['documents', ERASURE, 'givenAgain', 'erasure'],
    ['memories', ERASURE, 'givenAgain', 'erasure'],
    ['passages', ERASURE, 'givenAgain', 'erasure'],
    ['documents', ERASURE, 'copiesTaken', 'erasure'],
    ['memories', ERASURE, 'copiesTaken', 'erasure'],
    ['ingest_jobs', ERASURE, 'erasePersonRows', 'erasure'],
    ['memories', ERASURE, 'erasePersonRows', 'erasure'],
    ['memories', ERASURE, 'erasePersonRows>spansCleared', 'erasure'],
    ['passage_lexicon', ERASURE, 'erasePersonRows>rewritePassage', 'erasure'],
    ['passages', ERASURE, 'erasePersonRows>rewritePassage', 'erasure'],
    ['record_participants', ERASURE, 'erasePersonRows', 'erasure'],
    ['record_types', ERASURE, 'erasePersonRows', 'erasure'],
    ['record_vectors', ERASURE, 'erasePersonRows', 'erasure'],
    ['table_lines', ERASURE, 'erasePersonRows>rewritePassage', 'erasure'],
    ['vocabulary_units', ERASURE, 'erasePersonRows', 'erasure'],
    ['vocabulary_units', ERASURE, 'unitRewritten', 'erasure'],
    ['written_as_one', ERASURE, 'erasePersonRows', 'erasure'],
    ['family_tier3_dictionaries', MATERIAL, 'replaceDictionary', 'erasure'],
    ['entity_identity', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_generations', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_judgments', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_keys', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_operations', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_proposals', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_roots', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['identity_names', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],
    ['person_requests', 'services/core/src/repositories/identityClasses.ts', 'eraseIdentities', 'erasure'],


    ['identity_links', 'services/core/src/repositories/identityInputs.ts', 'writeIdentityInputs', 'classes'],
    ['identity_operations', 'services/core/src/repositories/identityInputs.ts', 'writeIdentityInputs', 'classes'],
    ['identity_vetoes', 'services/core/src/repositories/identityInputs.ts', 'writeIdentityInputs', 'classes'],
    ['identity_generations', 'services/core/src/repositories/identityGenerations.ts', 'publishGeneration', 'classes'],
    ['identity_roots', 'services/core/src/repositories/identityGenerations.ts', 'publishGeneration', 'classes'],
    ['identity_names', 'services/core/src/repositories/identityGenerations.ts', 'publishGeneration', 'classes'],

    ['identity_judgments', 'services/core/src/repositories/identitySteps.ts', 'keepRows', 'step'],
    ['identity_keys', 'services/core/src/repositories/identitySteps.ts', 'keepRows', 'step'],
    ['identity_proposals', 'services/core/src/repositories/identitySteps.ts', 'keepRows', 'step'],
    // The version open on a document's row, closed where the recovery ended the last page held for it: an id and two numbers.
    ['documents', 'services/core/src/repositories/documentStages.ts', 'endHeldOf', 'nothing'],
    ['documents', 'services/core/src/repositories/documentStages.ts', 'withholdingParts', 'nothing'],
    ['memories', 'services/core/src/repositories/documentStages.ts', 'withholdingParts', 'nothing'],
    ['passage_lexicon', 'services/core/src/repositories/documentStages.ts', 'withheldWords', 'nothing'],
    ['vocabulary_units', 'services/core/src/repositories/documentStages.ts', 'withholdingParts', 'nothing'],
    ['identity_judgments', 'services/core/src/repositories/identitySteps.ts', 'writeSlice', 'nothing'],
    ['identity_keys', 'services/core/src/repositories/identitySteps.ts', 'writeSlice', 'nothing'],
    ['identity_proposals', 'services/core/src/repositories/identitySteps.ts', 'writeSlice', 'nothing'],
    // The bench's step computed again from scratch: the archives of its own scratch database emptied (tools/identity-bench/drive.ts).
    ['identity_judgments', 'tools/identity-bench/drive.ts', 'driveProject', 'nothing'],
    ['identity_keys', 'tools/identity-bench/drive.ts', 'driveProject', 'nothing'],
    ['identity_proposals', 'tools/identity-bench/drive.ts', 'driveProject', 'nothing'],
    // The question's series with the step on: the judgments of its own scratch database emptied, so that the step asks the model all along.
    ['identity_judgments', 'tools/masking-benchmark/latency.real.ts', 'the module', 'nothing'],
    // The check of a release on a server: the query of its large Space, whose rows are invented (tools/release/installation/large.ts).
    ['documents', 'tools/release/installation/large.ts', 'largeQuery', 'nothing'],
    ['passage_lexicon', 'tools/release/installation/large.ts', 'largeQuery', 'nothing'],
    ['passages', 'tools/release/installation/large.ts', 'largeQuery', 'nothing'],

    ['person_requests', 'services/core/src/repositories/personRequests.ts', 'askingCtes', 'request'],

    ['vocabulary_counts', 'services/core/db/vocabulary_counted.sql', 'vocabulary_counted', 'counted'],
    ['vocabulary_parts', 'services/core/db/vocabulary_counted.sql', 'vocabulary_counted', 'counted'],

    ['documents', ERASURE, 'documentsDeleted', 'nothing'],
    ['documents', ERASURE, 'lockDocuments', 'nothing'],
    ['ingest_jobs', ERASURE, 'documentsDeleted', 'nothing'],
    ['memories', ERASURE, 'documentsDeleted', 'nothing'],
    // What names a memory replaced, cleared at its deletion and settled once it has committed: the replacing documents it locks, every job that bound it (storeErasure.ts).
    ['documents', ERASURE, 'bindingsTaken', 'nothing'],
    ['ingest_jobs', ERASURE, 'bindingsTaken', 'nothing'],
    ['documents', ERASURE, 'bindingsSettled', 'nothing'],
    ['ingest_jobs', ERASURE, 'bindingsSettled', 'nothing'],
    // A chat's deletions (chatDeletions.ts): a turn's rows deleted, its tombstone emptied, a document's facts taken from the answers that listed
    // them (storeErasure.ts); an answer derived from what a deletion took retired (derivedAnswers.ts).
    ['conversation_messages', 'services/core/src/repositories/chatDeletions.ts', 'deleteMessage', 'nothing'],
    ['conversation_messages', 'services/core/src/repositories/derivedAnswers.ts', 'walkOf>cte', 'nothing'],
    ['conversation_messages', ERASURE, 'factsUnlisted', 'nothing'],
    ['record_types', 'services/core/src/repositories/createdTypes.ts', 'withdrawUnnamed', 'nothing'],
    // A type an administrator declares (typeDeclarations.ts): its version and its vocabulary's unit, held by the masker; a version's state.
    ['record_types', 'services/core/src/repositories/typeDeclarations.ts', 'declareVersion', 'declared'],
    ['vocabulary_units', 'services/core/src/repositories/typeDeclarations.ts', 'declareVersion', 'declared'],
    ['record_types', 'services/core/src/repositories/typeDeclarations.ts', 'setTypeState', 'nothing'],
    ['record_types', 'services/core/src/repositories/typeDeclarations.ts', 'setTypeWriters', 'nothing'],
    ['vocabulary_units', 'services/core/src/repositories/createdTypes.ts', 'withdrawUnnamed', 'nothing'],
    ['record_vectors', ERASURE, 'clearRecordVectors', 'nothing'],
    ['ingest_jobs', STAGES, 'StageTransaction.enqueueNext', 'nothing'],
    ['ingest_jobs', STAGES, 'StageTransaction.finishPages', 'nothing'],
    ['ingest_jobs', STAGES, 'endHeldOf', 'nothing'],
    ['ingest_jobs', STAGES, 'endPagesLeft', 'nothing'],
    ['tier3_namespaces', STAGES, 'retireUnnamed', 'nothing'],
    ['ingest_jobs', JOBS, 'claimIngestJobsCounting', 'nothing'],
    ['ingest_jobs', JOBS, 'finishIngestJob', 'nothing'],
    ['ingest_jobs', JOBS, 'recoverIngestJobStages', 'nothing'],
    ['ingest_jobs', JOBS, 'releaseIngestJobs', 'nothing'],
    ['ingest_jobs', JOBS, 'succeedInTransaction', 'nothing'],
    ['ingest_jobs', JOBS, 'sweepIngestJobs', 'nothing'],
    ['ingest_jobs', JOBS, 'waitOrEnd', 'nothing'],
    ['person_requests', 'services/core/src/repositories/personRequests.ts', 'closePersonRequest', 'nothing'],
    // The generations from before a deletion's publication, once no answer reads them, their classes and name keys with them by the cascade.
    ['identity_generations', 'services/core/src/repositories/identityGenerations.ts', 'retireGenerations', 'nothing'],
    // A writer's rows taken by her namespace, a batch a part, her id cleared where a row stays without her (writerRows.ts).
    ['conversation_messages', WRITER_ROWS, 'takeMessages', 'nothing'],
    ['memories', WRITER_ROWS, 'WRITER_PARTS.memories.take', 'nothing'],
    ['ingest_jobs', WRITER_ROWS, 'WRITER_PARTS.ingest_jobs.take', 'nothing'],
    ['person_requests', WRITER_ROWS, 'WRITER_PARTS.person_requests.take', 'nothing'],
    ['record_types', WRITER_ROWS, 'WRITER_PARTS.record_types.take', 'nothing'],
    // The worker's deletion of a Space or a project marked deleted, a step a batch of one table's rows, leaves first (deletions.ts); the last
    // values of a Space's names kept, as the masker seals them, in the statement that deletes them, and let go once no text keys them (erasureMaterial.ts).
    ['entity_canonicals', MATERIAL, 'takeSpaceValues', 'purge'],
    ['entity_canonicals', MATERIAL, 'checkKept', 'nothing'],
    ['entity_values', MATERIAL, 'takeSpaceValues', 'nothing'],
    ['memories', DELETIONS, 'spaceStep', 'nothing'],
    ['conversation_messages', DELETIONS, 'SPACE_ROWS.conversation_messages.purged', 'nothing'],
    ['entity_values', DELETIONS, 'SPACE_ROWS.entity_values.purged', 'nothing'],
    ['family_tier3_dictionaries', DELETIONS, 'SPACE_ROWS.family_tier3_dictionaries.purged', 'nothing'],
    ['ingest_jobs', DELETIONS, 'SPACE_ROWS.ingest_jobs.purged', 'nothing'],
    ['seen_together', DELETIONS, 'SPACE_ROWS.seen_together.purged', 'nothing'],
    ['tier3_namespaces', DELETIONS, 'SPACE_ROWS.tier3_namespaces.purged', 'nothing'],
    ['url_writings', DELETIONS, 'SPACE_ROWS.url_writings.purged', 'nothing'],
    ['entity_canonicals', DELETIONS, 'PROJECT_ROWS.entity_canonicals.purged', 'nothing'],
    ['entity_identity', DELETIONS, 'PROJECT_ROWS.entity_identity.purged', 'nothing'],
    ['entity_values', DELETIONS, 'PROJECT_ROWS.entity_values.purged', 'nothing'],
    ['family_tier3_dictionaries', DELETIONS, 'PROJECT_ROWS.family_tier3_dictionaries.purged', 'nothing'],
    ['identity_generations', DELETIONS, 'PROJECT_ROWS.identity_generations.purged', 'nothing'],
    ['identity_judgments', DELETIONS, 'PROJECT_ROWS.identity_judgments.purged', 'nothing'],
    ['identity_keys', DELETIONS, 'PROJECT_ROWS.identity_keys.purged', 'nothing'],
    ['identity_links', DELETIONS, 'PROJECT_ROWS.identity_links.purged', 'nothing'],
    ['identity_names', DELETIONS, 'PROJECT_ROWS.identity_names.purged', 'nothing'],
    ['identity_operations', DELETIONS, 'PROJECT_ROWS.identity_operations.purged', 'nothing'],
    ['identity_proposals', DELETIONS, 'PROJECT_ROWS.identity_proposals.purged', 'nothing'],
    ['identity_roots', DELETIONS, 'PROJECT_ROWS.identity_roots.purged', 'nothing'],
    ['identity_vetoes', DELETIONS, 'PROJECT_ROWS.identity_vetoes.purged', 'nothing'],
    ['person_requests', DELETIONS, 'PROJECT_ROWS.person_requests.purged', 'nothing'],
    ['record_types', DELETIONS, 'PROJECT_ROWS.record_types.purged', 'nothing'],
    ['seen_together', DELETIONS, 'PROJECT_ROWS.seen_together.purged', 'nothing'],
    ['tier3_namespaces', DELETIONS, 'PROJECT_ROWS.tier3_namespaces.purged', 'nothing'],
    ['url_writings', DELETIONS, 'PROJECT_ROWS.url_writings.purged', 'nothing'],
    ['vocabulary_counts', DELETIONS, 'PROJECT_ROWS.vocabulary_counts.purged', 'nothing'],
    ['vocabulary_parts', DELETIONS, 'PROJECT_ROWS.vocabulary_parts.purged', 'nothing'],
    ['vocabulary_units', DELETIONS, 'PROJECT_ROWS.vocabulary_units.purged', 'nothing'],
];

/** Why a place is left out of the census, by its kind. */
const WHY = {
    gate: 'gate 13 and its server: its checks, its oracle and their cases, and its run as the service\'s role, on a scratch database of their own (tools/db/check.ts); the server\'s start and image, whose psql reads its version and settings and writes no row; the run of the gates, which names psql in its prose',
    emission: 'the DDL, an emission: its functions are read in the reviewed files it copies (tools/ddl/emit.ts)',
    index: 'the index\'s own SQLite store, which holds no table of the schema (tools/indexer/db.ts)',
    bench: 'the identity bench\'s command, whose psql drops, when the run is told to stop, the scratch databases named with its bench\'s pid, and writes no row (tools/identity-bench/run.sh)',
    restore: 'the restore\'s data step, which loads every table of the schema, its names read from the catalog, from a cluster the copies recovered into a database the schema\'s step just made, empty, as its superuser and as the replication loads, in one transaction (tools/copies/load.ts)',
    check: 'the check of a release on a server: its people\'s issuer, Keycloak, and the database that is Keycloak\'s alone, which hold no table of the schema (tools/release/server/)',
} as const;

/** What a file of no reading names that the census reads as a writer may: the schema core; a client of a database. */
const SCHEMA = 'the schema core';
const CLIENT = 'a client of a database';
type Named = typeof SCHEMA | typeof CLIENT;
/** An SQL file but the reviewed, which the census does not read. */
const UNREAD_SQL = 'SQL the census does not read';

/**
 * What is left out, by name, each with its reason: each there and still so -- a module or the reviewed SQL writing a table of the census or
 * naming a write the reader cannot resolve, an SQL file elsewhere or a folder of them, a file of no reading naming what it is declared to name.
 */
const LEFT_OUT: ReadonlyArray<readonly [string, keyof typeof WHY, ...Named[]]> = [
    ['services/core/db/ddl.sql', 'emission'],
    ['tools/db-up', 'gate', CLIENT],
    ['tools/db/actions.sql', 'gate'],
    ['tools/db/actors.sql', 'gate'],
    ['tools/db/catalog.sql', 'gate'],
    ['tools/db/compose.yml', 'gate', CLIENT],
    ['tools/db/deletes.sql', 'gate'],
    ['tools/db/identity.sql', 'gate'],
    ['tools/db/lists.sql', 'gate'],
    ['tools/db/oracle-cases.ts', 'gate'],
    ['tools/db/oracle-cases/', 'gate'],
    ['tools/db/oracle-catalog.sql', 'gate'],
    ['tools/db/oracle-initdb.sql', 'gate'],
    ['tools/db/principal.sql', 'gate'],
    ['tools/db/service-role.ts', 'gate'],
    ['tools/db/stamps.sql', 'gate'],
    ['tools/db/tags-hold.sql', 'gate'],
    ['tools/db/textsearch.sh', 'gate', CLIENT],
    ['tools/db/type-contract-vectors.sql', 'gate'],
    ['tools/db/type-contract.sql', 'gate'],
    ['tools/db/unit-key.sql', 'gate'],
    ['tools/db/value-subjects.sql', 'gate'],
    ['tools/db/verify.sql', 'gate'],
    ['tools/identity-bench/run.sh', 'bench', CLIENT],
    ['tools/copies/load.ts', 'restore'],
    ['tools/indexer/db.ts', 'index'],
    ['tools/release/server/cluster/issuer.yaml', 'check', CLIENT],
];
/** The entry that leaves a file out: its own, or its folder's -- an SQL file of the folder itself, as the oracle reads its cases (tools/db/oracle.test.ts). */
const leftOutBy = (file: string) => LEFT_OUT.find(([entry]) => entry === file || (entry.endsWith('/') && file.startsWith(entry) && /^[^/]*\.sql$/.test(file.slice(entry.length))));

/** The writes the reader cannot resolve that are declared, by file, function and reason, each with what holds it. */
const UNRESOLVED_DECLARED: ReadonlyArray<readonly [string, string, Reason, string]> = [];

/** Why the census cannot read a write: the reader's reasons, and psql's own text in the reviewed SQL, which psql runs and no reading of SQL reads. */
type Reason = Unresolved | 'psql\'s own text';

/** A place of the census: the table it writes, or why the reader cannot name it, by its file and the function it is written in. */
type Place = { readonly table: string | null; readonly file: string; readonly within: string; readonly unresolved: Reason | null; readonly line: number;
    readonly hole?: { readonly line: number; readonly symbol: string } };
const keyOf = (p: Pick<Place, 'table' | 'file' | 'within'>): string => `${p.table} ${p.file} ${p.within}`;
const unresolvedKeyOf = (p: Pick<Place, 'file' | 'within' | 'unresolved'>): string => `${p.file} ${p.within}: ${p.unresolved}`;

/**
 * The schema core as a file of no reading names it, in any case: the word before a dot, its closing quote alone maybe, or before a comment the
 * dot may stand past; quoted alone, a script's string escaping either quote or neither, or between dollars; each U& its own, its escapes read -- four or six hex digits after a
 * backslash or the UESCAPE's character, a script's doubled one too --; on a search path, set or configured.
 */
const BARE_CORE = /(?<![\w$])core(?![\w$])(?:\\*")?\s*(?:\.|\/\*|--)/i;
const QUOTED_CORE = /\\*(["'])core\\*\1|(\$\w*\$)core\2/i;
const UNICODE_QUOTED = /U&(?=\\*(["'])(.*?)\\*\1(?:\s*UESCAPE\s*\\*'(.)\\*')?)/gi;
const SEARCH_PATH = /search_path\W[^;]*?(?<![\w$])core(?![\w$])/i;
const unicodeOf = (body: string, escape = '\\'): string => body.replace(new RegExp(`(?:${escape.replace(/\W/g, '\\$&')})+(?:\\+([0-9a-f]{6})|([0-9a-f]{4}))`, 'gi'),
    (whole: string, six?: string, four?: string) => (parseInt(six ?? four!, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(six ?? four!, 16)) : whole));
const namesTheSchema = (text: string): boolean => BARE_CORE.test(text) || QUOTED_CORE.test(text) || SEARCH_PATH.test(text)
    || [...text.matchAll(UNICODE_QUOTED)].some((m) => unicodeOf(m[2]!, m[3]).toLowerCase() === 'core');
/** A client of a database: Postgres's own and its library, a driver of Python's or of Go's, a connection's URL, any case, its name not a word's part. */
const NAMES_A_CLIENT = /(?<![A-Za-z0-9])(?:psql|pg_dump(?:all)?|pg_restore|libpq|psycopg\w*|asyncpg|pg8000|pgdb|sqlalchemy|pgx)(?![A-Za-z0-9])|postgres(?:ql)?(?:\+\w+)?:\/\/|jdbc:postgresql|lib\/pq\b/i;

/** What a file of no reading names, its comments read as the rest. */
const namedIn = (text: string): Named[] => [...(namesTheSchema(text) ? [SCHEMA] as const : []), ...(NAMES_A_CLIENT.test(text) ? [CLIENT] as const : [])];

/** The node of `source` a position is in, the deepest. */
function nodeAt(source: ts.SourceFile, position: number): ts.Node {
    let node: ts.Node = source;
    for (;;) {
        const child = node.getChildren(source).find((c) => c.getStart(source) <= position && position < c.getEnd());
        if (child === undefined) return node;
        node = child;
    }
}

/** What an object literal is held by: its variable, its property, what it is assigned to; `{}` where nothing names it. */
function ownerOf(object: ts.Node, source: ts.SourceFile): string {
    let n = object.parent;
    while (n !== undefined && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n))) n = n.parent;
    if (n !== undefined && ts.isVariableDeclaration(n)) return n.name.getText(source);
    if (n !== undefined && ts.isPropertyAssignment(n) && ts.isObjectLiteralExpression(n.parent)) return `${ownerOf(n.parent, source)}.${n.name.getText(source)}`;
    if (n !== undefined && ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) return n.left.getText(source);
    return '{}';
}

/** A function's own name where gate 13's names none or names it alone: an object's method by its object, a class's field, an assignment. */
function ownName(fn: ts.SignatureDeclaration, named: string | null, source: ts.SourceFile): string | null {
    const holder = ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn) || ts.isSetAccessor(fn) ? fn.parent : ts.isPropertyAssignment(fn.parent) ? fn.parent.parent : null;
    if (named !== null && holder !== null && ts.isObjectLiteralExpression(holder)) return `${ownerOf(holder, source)}.${named}`;
    if (named !== null) return named;
    const parent = fn.parent;
    if (ts.isPropertyDeclaration(parent) && ts.isClassLike(parent.parent)) return `${parent.parent.name?.text ?? 'class'}.${parent.name.getText(source)}`;
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === fn) return parent.left.getText(source);
    return null;
}

/** The function a node is written in, by gate 13's name of each function around it and each one's owner, the outermost first: `outer>inner`. */
function placeNameOf(node: ts.Node, source: ts.SourceFile): string {
    const names: string[] = [];
    for (let n: ts.Node | undefined = node.parent; n !== undefined; n = n.parent) {
        if (!ts.isFunctionLike(n)) continue;
        // Gate 13 names this function where the name it gives a node inside it is not the one it gives the function's own place.
        const inside = functionNameOf(n.getChildren(source)[0] ?? n, source);
        const own = ownName(n, inside !== functionNameOf(n, source) ? inside : null, source);
        if (own !== null) names.unshift(own);
    }
    return names.length === 0 ? 'the module' : names.join('>');
}

const read = new Map<string, { readonly text: string; readonly places: Place[] }>();

/**
 * The places of one file's SQL text: of a module, each string and template, its interpolations holes and a hole where a `+` joins it to
 * more, each by the functions it is in; of the reviewed SQL, its text (sqlWrites.ts).
 */
function placesInText(file: string, text: string): Place[] {
    const cached = read.get(file);
    if (cached !== undefined && cached.text === text) return cached.places;
    const places: Place[] = [];
    const kind = kindOf(file);
    // A write of the census: its table's; a name without its schema, one a table of the census has; a verb built, before such a table.
    const add = (writes: readonly SqlWrite[], within: (at: number) => string, line: (at: number) => number, hole: (w: SqlWrite) => Place['hole']) => {
        for (const w of writes) {
            const table = tableOf(w.schema, w.table);
            const ofCensus = w.unresolved === null ? table !== null : w.unresolved === 'a name without its schema' ? tableOf('core', w.table) !== null
                : w.table === null || table !== null;
            if (ofCensus) places.push({ table: w.unresolved === null ? table : null, file, within: within(w.at), unresolved: w.unresolved, line: line(w.at), hole: hole(w) });
        }
    };
    if (kind === 'module') {
        const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
        const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;
        for (const { node, body, spans, before } of moduleTexts(source)) {
            // The interpolation a whole name is, an identifier or a property: a table's symbol, which the index may resolve on its line.
            const hole = (w: SqlWrite): Place['hole'] => {
                const expression = w.hole === null ? undefined : spans[body.slice(0, w.hole).split(HOLE).length - 1 - before.length]?.expression;
                const symbol = expression === undefined ? undefined : ts.isIdentifier(expression) ? expression.text : ts.isPropertyAccessExpression(expression) ? expression.name.text : undefined;
                return symbol === undefined ? undefined : { line: lineOf(expression!.getStart(source)), symbol };
            };
            add(sqlWrites(body), () => placeNameOf(node, source), (at) => lineOf(node.getStart(source)) + body.slice(0, at).split('\n').length - 1, hole);
        }
    } else if (kind === 'sql') {
        const writes = sqlWrites(text);
        add(writes, (at) => writes.find((w) => w.at === at)?.within ?? 'the file', (at) => text.slice(0, at).split('\n').length, () => undefined);
        // psql's own text, which the DDL carries to psql and no reading of SQL reads: a meta-command, a variable glued to its colon -- not a
        // cast's colons, nor an array's slice in brackets.
        const t = tokens(text);
        let brackets = 0;
        const own = t.find((tok, k) => {
            if (tok.kind === 'punct' && (tok.text === '[' || tok.text === ']')) brackets = Math.max(0, brackets + (tok.text === '[' ? 1 : -1));
            return tok.kind === 'punct' && (tok.text === '\\' || (tok.text === ':' && brackets === 0 && t[k + 1] !== undefined && t[k + 1]!.at === tok.end
                && t[k + 1]!.kind !== 'punct' && !(t[k - 1]?.kind === 'punct' && t[k - 1]!.text === ':' && t[k - 1]!.end === tok.at)));
        });
        if (own !== undefined) places.push({ table: null, file, within: 'the file', unresolved: 'psql\'s own text', line: text.slice(0, own.at).split('\n').length });
    }
    read.set(file, { text, places });
    return places;
}

const imported = new Map<string, { readonly text: string; readonly paths: readonly string[]; readonly strings: readonly string[] }>();

/**
 * What a module reaches: the modules it imports, by their paths from the root -- each import or export from a relative path that is no type's
 * alone, and each import() of one --; and its strings and templates' texts, where a path it runs or imports at run time stands.
 */
function importsOf(file: string, text: string): { readonly paths: readonly string[]; readonly strings: readonly string[] } {
    const cached = imported.get(file);
    if (cached !== undefined && cached.text === text) return cached;
    const paths: string[] = [];
    const strings: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
            // A declaration's path is no string the module runs; a type's alone reaches nothing at run time.
            const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly === true : node.isTypeOnly;
            const from = node.moduleSpecifier;
            if (!typeOnly && from !== undefined && ts.isStringLiteral(from) && from.text.startsWith('.')) paths.push(posix.normalize(posix.join(dirname(file), from.text)));
            return;
        }
        const from = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
        if (from !== undefined && ts.isStringLiteral(from) && from.text.startsWith('.')) paths.push(posix.normalize(posix.join(dirname(file), from.text)));
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) strings.push(node.text);
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    const read = { text, paths, strings };
    imported.set(file, read);
    return read;
}

/** The writes the index resolves (index/table_access.jsonl), each in the functions its call on its line is written in. */
function placesByIndex(files: ReadonlyMap<string, string>, rows: readonly IndexRow[]): Place[] {
    const sources = new Map<string, { readonly source: ts.SourceFile; readonly lines: readonly string[] }>();
    return rows.filter((row) => row.mode === 'write' && TABLES.has(row.table) && files.has(row.file)).flatMap((row) => {
        if (!sources.has(row.file)) {
            const text = files.get(row.file)!;
            sources.set(row.file, { source: ts.createSourceFile(row.file, text, ts.ScriptTarget.Latest, true), lines: text.split('\n') });
        }
        const { source, lines } = sources.get(row.file)!;
        const line = lines[row.line - 1];
        if (line === undefined || row.line < 1) return [];
        const call = line.search(/\.(insert|update|delete)\s*\(/);
        const node = nodeAt(source, source.getPositionOfLineAndCharacter(row.line - 1, call !== -1 ? call + 1 : Math.max(0, line.search(/\S/))));
        return [{ table: row.table, file: row.file, within: placeNameOf(node, source), unresolved: null, line: row.line }];
    });
}

/** The index's rows past their files' ends: an index older than the tree, which names no place. */
const staleRows = (files: ReadonlyMap<string, string>, rows: readonly IndexRow[]): string[] => rows
    .filter((row) => files.has(row.file) && (row.line < 1 || row.line > files.get(row.file)!.split('\n').length)).map((row) => `${row.file}:${row.line}`);

const SYMBOLS = tableSymbols();

/**
 * The census of `files`: the writers of its tables and what it cannot resolve, outside what is left out -- a symbol interpolated as a
 * whole name resolved where the index reads one table on its line and the symbol is that table's, and only then --; the files of no reading
 * that name a table of the census or a client of a database; and what is left out by name found writing or naming.
 */
function census(files: ReadonlyMap<string, string> = TREE, rows: readonly IndexRow[] = indexRows()) {
    const leftOut = new Set(LEFT_OUT.map(([file]) => file));
    const read = new Map([...files].filter(([file]) => !bySuitesAlone(file)));
    const every = [...placesByIndex(files, rows), ...[...files].flatMap(([file, text]) => placesInText(file, text))].flatMap((p): Place[] => {
        if (p.unresolved !== 'a name built at run time' || p.hole === undefined) return [p];
        const resolved = rows.filter((row) => row.file === p.file && row.line === p.hole!.line && row.mode !== 'define');
        // The index's one row on the line, and the hole's own symbol its table's: else what the hole holds is no table the index read.
        if (resolved.length !== 1 || !SYMBOLS.get(resolved[0]!.table)?.has(p.hole.symbol)) return [p];
        return TABLES.has(resolved[0]!.table) ? [{ ...p, table: resolved[0]!.table, unresolved: null }] : [];
    });
    const places = every.filter((p) => read.has(p.file));
    const naming = [...read].flatMap(([file, text]) => (kindOf(file) === 'other' ? namedIn(text).map((what) => `${file}: ${what}`)
        : kindOf(file) === 'elsewhere' && leftOutBy(file) === undefined ? [`${file}: ${UNREAD_SQL}`] : []));
    const declared = new Set(LEFT_OUT.flatMap(([file, , ...names]) => names.map((what) => `${file}: ${what}`)));
    // A testing/ module that writes, or reaches one that does through testing/ modules, is the suites' only where gate 2 holds it so: imported
    // by no module the census reads, and run by none of them -- its path, from testing/ on, in a module's string or a script's line.
    const fixtures = new Set(every.map((p) => p.file).filter((file) => !read.has(file) && !SUITES_ALONE[0]!.test(file)));
    for (let grew = true; grew;) {
        grew = false;
        for (const [file, text] of files) {
            if (fixtures.has(file) || read.has(file) || SUITES_ALONE[0]!.test(file) || !importsOf(file, text).paths.some((path) => fixtures.has(path))) continue;
            fixtures.add(file);
            grew = true;
        }
    }
    const tail = (fixture: string) => fixture.slice(fixture.lastIndexOf('testing/'));
    const ruled = fixtures.size === 0 ? [] : [...read].flatMap(([file, text]) => {
        const holds = kindOf(file) === 'module' ? (by: string) => importsOf(file, text).paths.includes(by) || importsOf(file, text).strings.some((s) => s.includes(tail(by)))
            : kindOf(file) === 'other' ? (by: string) => text.includes(tail(by)) : () => false;
        return [...fixtures].filter(holds).map((by) => `${file}: ${by}, which a suite alone may hold`);
    });
    return {
        writers: [...new Set(places.filter((p) => p.unresolved === null && !leftOut.has(p.file)).map(keyOf))].sort(),
        unresolved: [...new Set(places.filter((p) => p.unresolved !== null && !leftOut.has(p.file)).map(unresolvedKeyOf))].sort(),
        named: [...naming.filter((line) => !declared.has(line)), ...ruled].sort(),
        leftOutWriting: new Set([...places.filter((p) => leftOut.has(p.file)).map((p) => `${p.file}: writes`), ...naming.filter((line) => declared.has(line))]),
    };
}

const declaredKeys = DECLARED.map(([table, file, at]) => keyOf({ table, file, within: at }));

/** What of the list of what is left out does not hold in `files`: a file or a folder named that is gone, or a file that writes, or names, nothing of the census. */
const leftOutFaults = (files: ReadonlyMap<string, string>, found: ReturnType<typeof census>): string[] => LEFT_OUT.flatMap(([file, , ...names]) =>
    (![...files.keys()].some((path) => leftOutBy(path)?.[0] === file) ? [`${file}: gone`]
        : kindOf(file) === 'other' ? names.filter((what) => !found.leftOutWriting.has(`${file}: ${what}`)).map((what) => `${file}: names ${what} no more`)
        : kindOf(file) === 'module' || kindOf(file) === 'sql' ? (found.leftOutWriting.has(`${file}: writes`) ? [] : [`${file}: writes no more`]) : []));

/** The census of the tree with `planted` files added -- each a path and its text --, and those of `gone` taken out; and its files. */
const plantedCensus = (planted: Readonly<Record<string, string>>, gone: readonly string[] = [], rows: readonly IndexRow[] = indexRows()) => {
    const files = new Map(TREE);
    for (const file of gone) files.delete(file);
    for (const [file, text] of Object.entries(planted)) files.set(file, text);
    return { ...census(files, rows), files };
};
const { files: TREE, unread: UNREAD } = tree();
const BASE = census(TREE);

test('every writer of a person\'s rows is declared, with the barrier that holds it, and every one declared writes', () => {
    assert.deepEqual(staleRows(TREE, indexRows()), [], 'a row of the index past its file\'s end: generate the index again (./tools/codemap-generate)');
    assert.equal(new Set(declaredKeys).size, declaredKeys.length, 'each writer declared once');
    assert.deepEqual(BASE.writers.filter((key) => !declaredKeys.includes(key)), [], 'a writer of a person\'s rows no barrier is declared for: declare it, with what holds it');
    assert.deepEqual(declaredKeys.filter((key) => !BASE.writers.includes(key)).sort(), [], 'a writer declared that writes no more: take it out');
});

test('what the reader cannot resolve is declared, each with its reason, never absent', () => {
    assert.deepEqual(BASE.unresolved, UNRESOLVED_DECLARED.map(([file, within, why]) => unresolvedKeyOf({ file, within, unresolved: why })).sort(),
        'a write whose table the reader cannot name: write its name whole, or declare it with what holds it');
});

test('an SQL file but the reviewed is left out by name, and no other file of no reading names the schema core or a client of a database, but one left out by name', () => {
    assert.deepEqual(BASE.named, [], 'an SQL file but the reviewed, or a file that names the schema core or a client of a database: leave it out by name, with its reason');
});

test('what is left out is left out by name, each with its reason: each there, and each writing still', () => {
    const named = LEFT_OUT.map(([file]) => file);
    assert.equal(new Set(named).size, named.length, 'each named once');
    assert.deepEqual(leftOutFaults(TREE, BASE), [], 'a file left out that is gone, or writes no table of the census: take it out of the list');
    assert.ok(LEFT_OUT.every(([, why]) => WHY[why].length > 0));
});

test('each barrier is declared where it lives: the route\'s in its statement, a stage\'s in the stages\' transaction, the erasure\'s in the erasure', () => {
    for (const [table, file, at, barrier] of DECLARED) {
        const { at: where } = BARRIERS[barrier];
        assert.ok(TABLES.has(table), `${table}: a table of the census`);
        assert.ok(where.length === 0 || (where as readonly string[]).includes(file), `${table} in ${file} ${at}: ${barrier} lives in ${where.join(', ')}`);
    }
    assert.ok(DECLARED.filter(([, file, , barrier]) => file === ROUTE && barrier === 'route').every(([, , at]) => ['statement', 'claimPart', 'documentRowPart'].includes(at)), 'the route\'s writes are parts of its one statement');
    assert.ok(DECLARED.filter(([, , , barrier]) => barrier === 'turn').every(([, , at]) => at === 'turnRowsPart'), 'a turn\'s writes are its one statement\'s');
    assert.ok(DECLARED.filter(([, file, , barrier]) => file === STAGES && barrier === 'stage').every(([, , at]) => at.startsWith('StageTransaction.')), 'a stage\'s writes are its transaction\'s');
});

test('the census is not vacuous: the index, a module\'s SQL text and a reviewed function each find writers of it', () => {
    const files = new Map([...TREE].filter(([file]) => !LEFT_OUT.some(([left]) => left === file)));
    const index = new Set(placesByIndex(files, indexRows()).map(keyOf));
    const text = new Set([...files].flatMap(([file, body]) => placesInText(file, body)).filter((p) => p.unresolved === null).map(keyOf));
    assert.ok(index.has(`passages ${STAGES} StageTransaction.insertPassages`), 'the index: a stage\'s passages');
    assert.ok(text.has(`entity_identity ${ROUTE} claimPart`) && text.has(`entity_identity ${REGISTRY} claimIdentities`), 'the SQL text: the claims');
    assert.ok(text.has('vocabulary_counts services/core/db/vocabulary_counted.sql vocabulary_counted'), 'a reviewed function: the counts');
    assert.ok(!index.has(`entity_identity ${ROUTE} claimPart`), 'the route\'s claim is SQL text, which the index does not resolve: read apart');
});

const probe = (text: string) => `import { sql } from 'drizzle-orm';\nexport async function operator(db) { return db.execute(sql\`${text}\`); }\n`;

test('writers planted and read by the census: an identifier quoted on one side, a comment after the verb, CREATE FUNCTION with no OR REPLACE, an operator\'s tool', () => {
    const cases: ReadonlyArray<readonly [string, Record<string, string>, string]> = [
        ['mixed quotes', { 'services/core/src/repositories/strayProbe.ts': probe('UPDATE "core".documents SET session_known = \'{}\' WHERE false') },
            'documents services/core/src/repositories/strayProbe.ts operator'],
        ['a comment', { 'services/core/src/repositories/strayProbe.ts': probe('UPDATE /* a comment */ core.documents SET session_known = \'{}\' WHERE false') },
            'documents services/core/src/repositories/strayProbe.ts operator'],
        ['CREATE FUNCTION', { 'services/core/db/stray_probe.sql': 'CREATE FUNCTION core.stray_probe() RETURNS void LANGUAGE sql AS $$ UPDATE core.documents SET session_known = \'{}\' WHERE false $$;\n' },
            'documents services/core/db/stray_probe.sql stray_probe'],
        ['an operator\'s tool', { 'tools/strayProbe.ts': probe('UPDATE core.documents SET session_known = \'{}\' WHERE false') }, 'documents tools/strayProbe.ts operator'],
    ];
    for (const [name, planted, writer] of cases) {
        const found = plantedCensus(planted);
        assert.deepEqual(found.writers.filter((key) => !declaredKeys.includes(key)), [writer], name);
    }
});

test('each form the reader reads, planted: identifiers in any quoting, any space or comment between tokens, every verb with ONLY, a CTE, a body under any tag, a rule, an E string\'s escapes', () => {
    const module = [
        "import { sql } from 'drizzle-orm';",
        "export const quoted = (db) => db.execute(sql`INSERT INTO \"core\".\"memories\" (memory_id) VALUES (1)`);",
        "export const unquoted = (db) => db.execute(sql`delete from core.passages where true`);",
        "export const spaced = (db) => db.execute(sql`UPDATE",
        "    -- a comment between two tokens",
        "    core /* and another */ . table_lines SET cells = '{}'`);",
        "export const only = (db) => db.execute('DELETE FROM ONLY core.written_as_one');",
        "export const merged = (db) => db.execute('MERGE INTO ONLY core.record_types AS t USING (SELECT 1) AS s ON true WHEN MATCHED THEN DELETE');",
        "export const one = (db) => db.execute('TRUNCATE core.documents');",
        "export const list = (db) => db.execute('TRUNCATE TABLE ONLY core.entity_values, core.vocabulary_units * CASCADE');",
        "export const copied = (db) => db.execute('COPY core.tier3_namespaces (ns) FROM STDIN');",
        "export const withA = (db) => db.execute(sql`WITH x AS (UPDATE core.entity_identity SET parts_only = false RETURNING 1) SELECT * FROM x`);",
    ].join('\n');
    const functions = `CREATE OR REPLACE FUNCTION core.replaced() RETURNS trigger LANGUAGE plpgsql AS $replaced$ BEGIN UPDATE core.ingest_jobs SET state = 'held'; RETURN NULL; END $replaced$;
CREATE FUNCTION core.made() RETURNS void LANGUAGE sql AS $$ DELETE FROM core.record_vectors $$;
CREATE PROCEDURE core.done() LANGUAGE sql AS 'INSERT INTO core.family_tier3_dictionaries VALUES (1)';
DO $do$ BEGIN INSERT INTO core.record_participants VALUES (1); END $do$;
CREATE RULE stray AS ON INSERT TO core.clusters DO INSTEAD UPDATE core.memories SET content = '';
CREATE RULE instead AS ON UPDATE TO core.projects DO INSTEAD DELETE FROM core.documents WHERE true;
CREATE RULE plain AS ON INSERT TO core.projects DO INSERT INTO core.passages (passage_id) VALUES (1);
CREATE FUNCTION core.escaped() RETURNS void LANGUAGE sql AS $$ DELETE FROM core.U&"d\\006Fcuments" WHERE true $$;
CREATE FUNCTION core.escaped_other() RETURNS void LANGUAGE sql AS $$ UPDATE core.U&"t!0061ble_lines" UESCAPE '!' SET cells = '{}' WHERE true $$;
CREATE OR REPLACE FUNCTION core.stray_escape(t text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE E'UPDATE core.documents\\nSET tags = ''{}''\\nWHERE project_id = $1' USING t; END $$;
CREATE FUNCTION core.stray_letter() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE E'DELETE FROM core.\\entity_identity WHERE true'; END $$;
`;
    const found = plantedCensus({ 'services/core/src/stray.ts': module, 'services/core/db/stray.sql': functions });
    assert.deepEqual(found.writers.filter((key) => !declaredKeys.includes(key)), [
        'documents services/core/src/stray.ts one', 'entity_identity services/core/src/stray.ts withA', 'entity_values services/core/src/stray.ts list',
        'family_tier3_dictionaries services/core/db/stray.sql done', 'ingest_jobs services/core/db/stray.sql replaced', 'memories services/core/db/stray.sql the file',
        'memories services/core/src/stray.ts quoted',
        'passages services/core/src/stray.ts unquoted', 'record_participants services/core/db/stray.sql DO', 'record_types services/core/src/stray.ts merged',
        'record_vectors services/core/db/stray.sql made', 'table_lines services/core/src/stray.ts spaced', 'tier3_namespaces services/core/src/stray.ts copied',
        'vocabulary_units services/core/src/stray.ts list', 'written_as_one services/core/src/stray.ts only',
        'documents services/core/db/stray.sql the file', 'passages services/core/db/stray.sql the file', 'documents services/core/db/stray.sql escaped',
        'table_lines services/core/db/stray.sql escaped_other', 'documents services/core/db/stray.sql stray_escape', 'entity_identity services/core/db/stray.sql stray_letter',
    ].sort());
});

test('every file under the four roots is read: a module, the reviewed SQL, any other for what it names; another SQL file is not, nor data or prose, by their ending, and a link is red', () => {
    assert.deepEqual(UNREAD, [], 'a link under the four roots: the census does not follow it');
    const write = 'DELETE FROM core.documents WHERE true;\n';
    const planted = { 'tools/stray.psql': write, 'tools/stray.pgsql': write, 'tools/strayUpper.SQL': write, 'tools/stray.bash': `psql -c "${write}"`,
        'tools/stray/Makefile': `run:\n\tpsql -c "${write.trim()}"\n`, 'tools/db/stray-job.yml': `command: ["psql", "-c", "${write.trim()}"]\n`,
        'tools/db/stray.Dockerfile': `RUN psql -c "${write.trim()}"\n`, 'tools/stray.weird': write, 'services/core/db/nested/stray.sql': write };
    const sql = ['tools/stray.psql', 'tools/stray.pgsql', 'tools/strayUpper.SQL', 'services/core/db/nested/stray.sql'];
    const both = ['tools/stray.bash', 'tools/stray/Makefile', 'tools/db/stray-job.yml', 'tools/db/stray.Dockerfile'];
    assert.deepEqual(plantedCensus(planted).named, Object.keys(planted).flatMap((file) => (sql.includes(file) ? [`${file}: ${UNREAD_SQL}`]
        : [`${file}: ${SCHEMA}`, ...(both.includes(file) ? [`${file}: ${CLIENT}`] : [])])).sort());
    const repo = mkdtempSync(join(tmpdir(), 'census-'));
    try {
        mkdirSync(join(repo, 'tools'));
        writeFileSync(join(repo, 'stray.sql'), write);
        symlinkSync('../stray.sql', join(repo, 'tools/stray.sql'));
        writeFileSync(join(repo, 'tools/stray.weird'), write);
        writeFileSync(join(repo, 'tools/notes.md'), write);
        writeFileSync(join(repo, 'tools/build'), `#!/bin/sh\npsql -c "${write.trim()}"\n`);
        writeFileSync(join(repo, 'tools/stray.swp'), write);
        writeFileSync(join(repo, '.gitignore'), '*.swp\n');
        execFileSync('git', ['init', '-q'], { cwd: repo });
        const walked = tree(repo);
        assert.deepEqual(walked.unread, ['tools/stray.sql: a link, which the census does not follow'], 'a file git ignores is a machine\'s own, none of the tree\'s');
        assert.deepEqual([...walked.files.keys()].sort(), ['tools/build', 'tools/stray.weird'], 'data and prose by their ending are not read; an ending of no reading is read for what it names');
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

test('@lesson another SQL file is red unless left out by name, its text unread; any other file of no reading, its comments read as the rest, is red where it names the schema core -- the word before a dot, any blank or comment between, in any quoting and case; quoted alone; on a search path -- or a client of a database: each half planted', () => {
    // An SQL file but the reviewed, whatever it holds: a write no reading of its text would see, a statement of no person's table, nothing.
    const sql: Record<string, string> = {
        'tools/db/stray-unicode.sql': 'INSERT INTO U&"co\\0072e".passages DEFAULT VALUES;\n',
        'tools/db/stray-unicode-table.sql': 'INSERT INTO core.U&"pass\\0061ges" DEFAULT VALUES;\n',
        'tools/db/stray-gap.sql': 'INSERT INTO core /* gap */ . /* gap */ passages DEFAULT VALUES;\n',
        'tools/ops/stray.PSQL': 'SELECT 1;\n', 'tools/ops/empty.pgsql': '',
    };
    assert.deepEqual(plantedCensus(sql).named, Object.keys(sql).map((file) => `${file}: ${UNREAD_SQL}`).sort(), 'the SQL files');
    // The same three writes in a script that runs them on a connection it is handed, no client named; the schema in each quoting and case.
    const run = (statement: string) => `def run(cursor):\n    cursor.execute(${statement})\n`;
    const schema: Record<string, string> = {
        'tools/ops/purge_unicode.py': run(`'INSERT INTO U&"co\\\\0072e".passages DEFAULT VALUES'`),
        'tools/ops/purge_unicode_table.py': run(`'INSERT INTO core.U&"pass\\\\0061ges" DEFAULT VALUES'`),
        'tools/ops/purge_gap.py': run(`'INSERT INTO core /* gap */ . /* gap */ passages DEFAULT VALUES'`),
        'tools/ops/purge_escape.py': run(`"UPDATE U&\\"co!0072e\\" UESCAPE '!' . documents SET tags = '{}'"`),
        'tools/ops/purge_six.py': run(`'DELETE FROM u&"CO\\\\+000072E".memories'`),
        'tools/ops/purge_one_side.py': run(`"DO $$ BEGIN EXECUTE format('DELETE FROM %I.documents WHERE true', 'core\\'); END $$"`),
        'tools/ops/purge_one_name.py': run(`'DELETE FROM "core\\".documents WHERE true'`),
        'tools/ops/purge_prefix.py': run(`f'DELETE FROM "{""}core".documents WHERE true'`),
        'tools/ops/purge_split.py': run(`'DELETE FROM "' + 'core".documents WHERE true'`),
        'tools/ops/purge_note.py': run(`'SELECT 1 -- U&\\" quotes a name\\n; DELETE FROM U&"\\\\0063ore".documents WHERE true'`),
        'tools/strayQuoted.sh': '#!/bin/sh\necho \'UPDATE "core"."documents" SET tags = 1\' > out.sql\n',
        'tools/strayCase.py': 'Q = "DELETE FROM CORE.Memories"\n',
        'tools/strayEscaped.py': 'Q = "DELETE FROM \\"core\\".\\"passages\\""\n',
        'tools/straySpaced.yml': 'query: DELETE FROM core . written_as_one\n',
        'tools/strayLine.py': 'Q = """DELETE FROM core -- the table\n.passages"""\n',
        'tools/strayAlone.py': 'Q = "SELECT format(\'%I.%I\', \'core\', \'documents\')"\n',
        'tools/strayDollars.py': 'Q = "SELECT format(\'%I.%I\', $$core$$, \'documents\')"\n',
        'tools/strayPath.sh': '#!/bin/sh\necho "SET search_path = pg_catalog, core;" > out.sql\n',
        'tools/db/stray.Dockerfile': 'RUN echo "TRUNCATE core.record_vectors"\n',
    };
    assert.deepEqual(plantedCensus(schema).named, Object.keys(schema).map((file) => `${file}: ${SCHEMA}`).sort(), 'the schema');
    // Red beyond a table of the census, by the rule, which reads no table and no comment apart: another table of core, a comment, a
    // sentence that ends on the word.
    const rule = plantedCensus({ 'tools/strayOther.py': 'Q = "DELETE FROM core.projects"\n', 'tools/strayComment.sh': '#!/bin/sh\n# psql -c "DELETE FROM core.documents"\n',
        'packages/anchor/python/genesysbrain/retry.py': '"""How long a client waits before it sends a refused request again to the core."""\nRETRY_AFTER_MS = 1000\n' });
    assert.deepEqual(rule.named, [`packages/anchor/python/genesysbrain/retry.py: ${SCHEMA}`, `tools/strayComment.sh: ${CLIENT}`, `tools/strayComment.sh: ${SCHEMA}`, `tools/strayOther.py: ${SCHEMA}`]);
    const clients: Record<string, string> = {
        'tools/strayPsql.sh': '#!/bin/sh\nPSQL=psql\n',
        'tools/strayDump.sh': '#!/bin/sh\npg_dump --schema-only > out.sql\n',
        'tools/strayDriver.py': 'import psycopg\n',
        'tools/strayUrl.yml': 'url: postgresql://127.0.0.1/x\n',
        'tools/strayLibrary.Dockerfile': 'RUN apt-get install -y LIBPQ-dev\n',
    };
    assert.deepEqual(plantedCensus(clients).named, Object.keys(clients).map((file) => `${file}: ${CLIENT}`).sort(), 'the clients');
    // Green: a word that holds core, the word before no dot, a U& name of another schema, a word a client's name stands in.
    const quiet = plantedCensus({
        'tools/strayOther.py': 'Q = "DELETE FROM hardcore.documents; DELETE FROM core_old.documents; DELETE FROM documents"\n',
        'tools/strayWords.sh': '#!/bin/sh\necho "the documents of core, the core service, genesysbrain/core:1, a psqlrc, pg_dumper, sqlalchemyish"\n',
        'tools/strayUnicode.py': 'Q = \'DELETE FROM U&"publi\\\\0063".documents\'\n',
    });
    assert.deepEqual(quiet.named, []);
    // Named, it is not red: a script left out by name with its reason; that name gone, or naming nothing more, is red.
    const [script] = LEFT_OUT.find(([file]) => file === 'tools/db-up')!;
    assert.ok(BASE.leftOutWriting.has(`${script}: ${CLIENT}`));
    const silent = plantedCensus({ [script]: '#!/bin/sh\necho up\n' });
    assert.deepEqual(leftOutFaults(silent.files, silent), [`${script}: names ${CLIENT} no more`]);
});

test('@lesson a writer no reading of SQL alone sees is red: psql\'s own text in the reviewed SQL, another SQL file, a script that names the schema core however it builds the rest, a client in a variable, a fixture a tool imports or runs, a write added to a file left out', () => {
    const write = (file: string, text: string) => plantedCensus({ [file]: text });
    const unresolved = (found: ReturnType<typeof plantedCensus>) => found.unresolved.filter((key) => !BASE.unresolved.includes(key));
    // psql's own text in the reviewed SQL: a meta-command before a write, one holding an apostrophe, one after it; a variable, a statement \set holds.
    for (const [file, text] of [['services/core/db/stray_on.sql', '\\set ON_ERROR_STOP on\nUPDATE core.memories SET content = $$x$$ WHERE true;\n'],
        ['services/core/db/stray_echo.sql', '\\echo Installing the person\'s erasure helper\nCREATE FUNCTION core.stray_erase(p uuid) RETURNS void LANGUAGE sql AS $$ DELETE FROM core.documents WHERE project_id = p $$;\n'],
        ['services/core/db/stray_g.sql', 'TRUNCATE core.passages \\g\n'], ['services/core/db/stray_var.sql', 'DELETE FROM :tbl WHERE true;\nINSERT INTO :"tbl" VALUES (1);\n'],
        ['services/core/db/stray_set.sql', '\\set q \'DELETE FROM core.written_as_one WHERE true\'\n:q;\n']] as const) {
        assert.ok(unresolved(write(file, text)).includes(`${file} the file: psql's own text`), file);
    }
    assert.deepEqual(unresolved(write('services/core/db/stray_cast.sql', 'SELECT 1::text, core.f(x := 1);\nCREATE FUNCTION core.head_of(a text[], n int) RETURNS text[] LANGUAGE sql RETURN a[1:n];\n')),
        [], 'a cast, a named argument and an array\'s slice are SQL\'s');
    // Files of no reading: another SQL file, whatever it builds; a script's line that opens with --, C's preprocessor, a name built after core,
    // core as a format's argument or on the search path, a partition built, two literals joined, a client named in a variable or a driver of another make.
    const planted: Record<string, readonly string[]> = {};
    const plant = (file: string, text: string, names: readonly string[]) => { planted[file] = names; return [file, text] as const; };
    const files = Object.fromEntries([
        plant('tools/ops/purge-on-cluster.sh', '#!/bin/sh\nkubectl exec -i deploy/core-db \\\n  -- psql -X -c "DELETE FROM core.documents WHERE true"\n', [SCHEMA, CLIENT]),
        plant('tools/db/stray-xor.sql', 'WITH gone AS (SELECT 1\n# 1) DELETE FROM core.documents WHERE true;\n', [UNREAD_SQL]),
        plant('tools/ops/native/purge.c', '#include <libpq-fe.h>\n#define PURGE "DELETE FROM core.documents WHERE true"\n', [SCHEMA, CLIENT]),
        plant('tools/db/stray-dynamic.sql', "DO $$ BEGIN EXECUTE format('DELETE FROM core.%I WHERE true', 'documents'); END $$;\n", [UNREAD_SQL]),
        plant('tools/db/stray-path.sql', 'SET search_path = core;\nDELETE FROM documents WHERE true;\n', [UNREAD_SQL]),
        plant('tools/db/space-purge.sql', 'DELETE FROM core.passage_lexicon_:space WHERE true;\n', [UNREAD_SQL]),
        plant('tools/ops/purge_joined.py', 'Q = ("DELETE FROM core." "documents WHERE true")\n', [SCHEMA]),
        plant('tools/ops/purge.sh', '#!/bin/sh\n"${GENESYSBRAIN_PSQL:-psql}" -X -c "SELECT 1"\n', [CLIENT]),
        plant('tools/ops/purge_alchemy.py', 'from sqlalchemy import create_engine\n', [CLIENT]),
        plant('tools/ops/purge_pool.py', 'from psycopg_pool import ConnectionPool\n', [CLIENT]),
        plant('tools/db/stray-variable.sql', 'DELETE FROM core.:tbl WHERE true;\n', [UNREAD_SQL]),
        plant('tools/ops/purge_field.py', 'Q = f"DELETE FROM core.{table} WHERE true"\n', [SCHEMA]),
        plant('tools/ops/purge-escaped.sh', '#!/bin/sh\necho "DELETE FROM core.\\$TABLE WHERE true" > out.sql\n', [SCHEMA]),
        plant('tools/ops/purge_plus.py', "Q = 'DELETE FROM core.' + table\n", [SCHEMA]),
        plant('tools/db/stray-argument.sql', "DO $$ BEGIN EXECUTE format('DELETE FROM %I.%I WHERE true', 'core', 'documents'); END $$;\n", [UNREAD_SQL]),
        plant('tools/db/stray-later-path.sql', 'SET search_path = pg_catalog, core;\nDELETE FROM documents WHERE true;\n', [UNREAD_SQL]),
        plant('tools/db/stray-config.sql', "SELECT set_config('search_path', 'core', false);\nDELETE FROM documents WHERE true;\n", [UNREAD_SQL]),
        plant('tools/purge-rows', "#!/usr/bin/env node\nclass Purge {\n    #statement = 'DELETE FROM core.documents WHERE true';\n}\n", [SCHEMA]),
        plant('tools/ops/purge.go', 'import "github.com/jackc/pgx/v5"\nimport _ "github.com/lib/pq"\n', [CLIENT]),
        plant('tools/ops/purge_pgdb.py', 'import pgdb\n', [CLIENT]),
        plant('tools/ops/purge.yml', 'url: postgresql+psycopg://127.0.0.1/x\njdbc: jdbc:postgresql://127.0.0.1/x\n', [CLIENT]),
        plant('tools/ops/purge_argument.py', 'Q = "DO $$ BEGIN EXECUTE format(\'DELETE FROM %I.%I WHERE true\', \'core\', \'documents\'); END $$"\n', [SCHEMA]),
        plant('tools/ops/purge-path.sh', '#!/bin/sh\necho "SET search_path = core; DELETE FROM documents WHERE true;" > out.sql\n', [SCHEMA]),
        plant('tools/ops/purge_config.py', 'Q = "SELECT set_config(\'search_path\', \'core\', false)"\n', [SCHEMA]),
        plant('tools/ops/purge_partition.py', 'Q = "DELETE FROM core.passage_lexicon_" + space\n', [SCHEMA]),
    ]);
    assert.deepEqual(plantedCensus(files).named, Object.entries(planted).flatMap(([file, names]) => names.map((what) => `${file}: ${what}`)).sort());
    // A fixture that writes, imported by a tool or run by one: left out by rule only where the suites alone hold it.
    const fixture = probe('DELETE FROM core.documents WHERE true');
    assert.deepEqual(plantedCensus({ 'tools/operator/testing/purgeRows.ts': fixture, 'tools/operator/purge.ts': "import { operator } from './testing/purgeRows.ts';\nawait operator(null);\n" }).named,
        ['tools/operator/purge.ts: tools/operator/testing/purgeRows.ts, which a suite alone may hold']);
    assert.deepEqual(plantedCensus({ 'services/core/src/repositories/testing/seedDemo.ts': fixture, 'tools/seed-demo': '#!/bin/sh\nexec ./tools/node services/core/src/repositories/testing/seedDemo.ts\n' }).named,
        ['tools/seed-demo: services/core/src/repositories/testing/seedDemo.ts, which a suite alone may hold']);
    assert.deepEqual(plantedCensus({ 'services/core/src/repositories/testing/seedDemo.ts': fixture, 'services/core/src/repositories/seedDemo.test.ts': "import { operator } from './testing/seedDemo.ts';\n" }).named, [], 'its suite');
    // Run in a child by a path a tool builds, imported at run time by a template, or reached through another testing/ module.
    const child = 'services/core/src/repositories/testing/seedDemoChild.ts';
    for (const [what, tool, text] of [
        ['a child', 'tools/seed-demo.ts', `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, [new URL('../${child}', import.meta.url).pathname]);\n`],
        ['a template', 'tools/seed-template.ts', `await import(\`../${child}\`);\n`],
    ] as const) assert.deepEqual(plantedCensus({ [child]: fixture, [tool]: text }).named, [`${tool}: ${child}, which a suite alone may hold`], what);
    assert.deepEqual(plantedCensus({ 'tools/sealed/testing/demoRows.ts': "export { catalogOf } from './toolRows.ts';\n", 'tools/sealed/seed-demo.ts': "import { catalogOf } from './testing/demoRows.ts';\n" }).named,
        ['tools/sealed/seed-demo.ts: tools/sealed/testing/demoRows.ts, which a suite alone may hold'], 'through another testing/ module');
    // Green: a type of a fixture's, which no run reads; a suite a script runs; the service called core in prose and in an image's name, before no dot.
    assert.deepEqual(plantedCensus({ 'tools/sealed/demoSpec.ts': "import type { ToolDocument } from './testing/toolRows.ts';\nexport const none: ToolDocument[] = [];\n",
        'tools/check-census': '#!/bin/sh\nexec ./tools/node --test tools/census/writerCensus.test.ts\n',
        'tools/ops/release': '#!/bin/sh\necho "Stopping the masker, then the core service."\ncrane pull "genesysbrain/core:$VERSION" "dist/core-$VERSION.tar"\n' }).named, []);
    // A file left out by name, a write added to it: red for the half it is not declared to name.
    const up = `${TREE.get('tools/db-up')}psql -X -c "DELETE FROM core.documents WHERE true"\n`;
    assert.deepEqual(plantedCensus({ 'tools/db-up': up }).named, [`tools/db-up: ${SCHEMA}`]);
});

test('what the reader cannot resolve, planted, is red: a name without its schema, an interpolation the index does not resolve, sql.raw, sql.identifier, format with EXECUTE', () => {
    const module = [
        "import { sql } from 'drizzle-orm';",
        "export const bare = (db) => db.execute(sql`UPDATE documents SET tags = '{}'`);",
        "export const hole = (db, table) => db.execute(sql`DELETE FROM core.${table} WHERE true`);",
        "export const raw = (db, name) => db.execute(sql`INSERT INTO ${sql.raw(name)} VALUES (1)`);",
        "export const identifier = (db, name) => db.execute(sql`UPDATE ${sql.identifier('core')}.${sql.identifier(name)} SET x = 1`);",
        "export const pieces = (db, rest) => db.execute(sql.raw('TRUNCATE TABLE ' + rest));",
        "export const partition = (db, key) => db.execute(sql.raw('DELETE FROM core.passage_lexicon_' + key));",
        "export const schemaOnly = (db, table) => db.execute(sql.raw('UPDATE core.' + table + \" SET tags = '{}'\"));",
        "export const copyJoined = (db, table) => db.execute(sql.raw('COPY core.' + table + ' FROM STDIN'));",
        "export const setJoined = (db, rest) => db.execute(sql.raw('UPDATE documents' + rest));",
        "export const keyword = (db, kw) => db.execute(sql`DELETE ${sql.raw(kw)} core.passages WHERE true`);",
        "export const intoKeyword = (db, kw) => db.execute(sql`INSERT ${sql.raw(kw)} core.memories (memory_id) VALUES (1)`);",
        "export const verb = (db, verb) => db.execute(sql`${sql.raw(verb)} core.documents SET tags = '{}' WHERE true`);",
    ].join('\n');
    const executes = [
        "CREATE FUNCTION core.formatted(t text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE format('UPDATE core.%I SET x = 1', t); EXECUTE stmt; END $$;",
        "CREATE FUNCTION core.whole(s text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE format('%s', s); END $$;",
        "CREATE FUNCTION core.joined(t text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'UPDATE core.' || quote_ident(t) || ' SET x = 1'; END $$;",
        "CREATE FUNCTION core.concatenated(t text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE concat('DELETE FROM core.', t); END $$;",
        "CREATE FUNCTION core.queued() RETURNS void LANGUAGE plpgsql AS $$ DECLARE r record; BEGIN FOR r IN SELECT q FROM core.queue LOOP EXECUTE r.q; END LOOP; END $$;",
        "CREATE FUNCTION core.element(a text[]) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE a[1]; END $$;",
        "CREATE FUNCTION core.tagged(t text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN EXECUTE $q$UPDATE core.$q$ || t || $q$ SET x = 1$q$; END $f$;",
        "SELECT format('DELETE FROM core.%I WHERE true', t) FROM pg_catalog.unnest(ARRAY['documents']) AS t \\gexec",
        '',
    ].join('\n');
    const found = plantedCensus({ 'services/core/src/stray.ts': module, 'services/core/db/stray.sql': executes });
    assert.deepEqual(found.unresolved.filter((key) => !BASE.unresolved.includes(key)), [
        'services/core/db/stray.sql formatted: a name built at run time', 'services/core/db/stray.sql formatted: a text EXECUTE runs that is no literal',
        'services/core/db/stray.sql whole: a text EXECUTE runs that is no literal', 'services/core/db/stray.sql joined: a text EXECUTE runs that is no literal',
        'services/core/db/stray.sql concatenated: a text EXECUTE runs that is no literal', 'services/core/db/stray.sql queued: a text EXECUTE runs that is no literal',
        'services/core/db/stray.sql element: a text EXECUTE runs that is no literal', 'services/core/db/stray.sql tagged: a text EXECUTE runs that is no literal',
        'services/core/src/stray.ts bare: a name without its schema', 'services/core/src/stray.ts hole: a name built at run time',
        'services/core/src/stray.ts identifier: a name built at run time', 'services/core/src/stray.ts pieces: a name built at run time',
        'services/core/src/stray.ts raw: a name built at run time', 'services/core/src/stray.ts partition: a name built at run time',
        'services/core/src/stray.ts schemaOnly: a name built at run time', 'services/core/src/stray.ts copyJoined: a name built at run time',
        'services/core/src/stray.ts setJoined: a name built at run time', 'services/core/src/stray.ts keyword: a verb built at run time',
        'services/core/db/stray.sql joined: a name built at run time', 'services/core/db/stray.sql tagged: a name built at run time',
        'services/core/db/stray.sql the file: a text EXECUTE runs that is no literal', 'services/core/db/stray.sql the file: psql\'s own text',
        'services/core/src/stray.ts intoKeyword: a verb built at run time', 'services/core/src/stray.ts verb: a verb built at run time',
    ].sort());
    // An interpolation the index resolves on its line is no hole: a table's symbol, as the index reads it there.
    const resolved = plantedCensus({ 'services/core/src/stray.ts': ["import { sql } from 'drizzle-orm';", "export const symbol = (db, documents) => db.execute(sql`UPDATE ${documents} SET tags = '{}'`);"].join('\n') },
        [], [...indexRows(), { table: 'documents', mode: 'unknown', file: 'services/core/src/stray.ts', line: 2 }]);
    assert.deepEqual([resolved.unresolved.filter((key) => !BASE.unresolved.includes(key)), resolved.writers.filter((key) => !declaredKeys.includes(key))],
        [[], ['documents services/core/src/stray.ts symbol']]);
    // Not where what the hole holds is no symbol, where the index reads another table on its line too, or where its one row is another's.
    const collision = ["import { sql } from 'drizzle-orm';", "export const one = (db, full, target) => full ? db.delete(projects) : db.execute(sql`DELETE FROM ${sql.raw(target)} WHERE true`);",
        "export const two = (db, documents) => [db.delete(projects), db.execute(sql`UPDATE ${documents} SET tags = '{}'`)];",
        "export const three = (db, full, target) => full ? db.delete(projects) : db.execute(sql.raw(`DELETE FROM ${target} WHERE true`));"].join('\n');
    const unresolved = plantedCensus({ 'services/core/src/stray.ts': collision }, [], [...indexRows(), { table: 'projects', mode: 'write', file: 'services/core/src/stray.ts', line: 2 },
        { table: 'projects', mode: 'write', file: 'services/core/src/stray.ts', line: 3 }, { table: 'documents', mode: 'unknown', file: 'services/core/src/stray.ts', line: 3 },
        { table: 'projects', mode: 'write', file: 'services/core/src/stray.ts', line: 4 }]);
    assert.deepEqual(unresolved.unresolved.filter((key) => !BASE.unresolved.includes(key)), ['services/core/src/stray.ts one: a name built at run time',
        'services/core/src/stray.ts three: a name built at run time', 'services/core/src/stray.ts two: a name built at run time'], 'the hole\'s own symbol is no table the index read on its line');
});

test('a verb or a keyword built at run time is red wherever it stands before a table of the census: the verb before its keyword, ONLY, TABLE', () => {
    const module = [
        "import { sql } from 'drizzle-orm';",
        "export const dry = (db, dryRun) => db.execute(sql`${dryRun ? sql.raw('SELECT count(*)') : sql.raw('DELETE')} FROM core.documents WHERE true`);",
        "export const into = (db, verb) => db.execute(sql`${sql.raw(verb)} INTO core.memories (memory_id) VALUES (1)`);",
        "export const only = (db, only) => db.execute(sql`DELETE FROM ${only} core.passage_lexicon WHERE true`);",
        "export const updateOnly = (db, only) => db.execute(sql`UPDATE ${only} core.documents SET tags = '{}'`);",
        "export const truncateTable = (db, t) => db.execute(sql`TRUNCATE ${t} core.documents`);",
        "export const copyOnly = (db, x) => db.execute(sql`COPY ${x} core.documents FROM STDIN`);",
        "export const mergeOnly = (db, only) => db.execute(sql`MERGE INTO ${only} core.documents AS d USING (SELECT 1) AS s ON true WHEN MATCHED THEN DELETE`);",
    ].join('\n');
    const found = plantedCensus({ 'services/core/src/stray.ts': module });
    assert.deepEqual(found.unresolved.filter((key) => !BASE.unresolved.includes(key)),
        ['copyOnly', 'dry', 'into', 'mergeOnly', 'only', 'truncateTable', 'updateOnly'].map((fn) => `services/core/src/stray.ts ${fn}: a verb built at run time`));
});

test('a place is named by its owners too: an object\'s method by its object, a class\'s field by its class, an assigned function by what it is assigned to, a standard body by its function', () => {
    const erasure = readFileSync(join(REPO, ERASURE), 'utf8') + ['', 'export const erasureHelpers = {',
        '    erasePerson(db: Transaction): Promise<unknown> {', '        return db.execute(sql`DELETE FROM core.memories WHERE true`);', '    },', '};', ''].join('\n');
    const owners = ["import { sql } from 'drizzle-orm';", 'export class Purger { purge = (db) => db.execute(sql`DELETE FROM core.documents WHERE true`); }',
        'export const api = {};', 'api.purge = (db) => db.execute(sql`DELETE FROM core.written_as_one WHERE true`);'].join('\n');
    const atomic = ['CREATE PROCEDURE core.p1() LANGUAGE sql BEGIN ATOMIC SELECT CASE WHEN true THEN 1 END; DELETE FROM core.documents WHERE true; END;',
        'CREATE PROCEDURE core.p2() LANGUAGE sql BEGIN ATOMIC SELECT 1; DELETE FROM core.documents WHERE true; END;', ''].join('\n');
    assert.deepEqual(plantedCensus({ [ERASURE]: erasure, 'services/core/src/stray.ts': owners, 'services/core/db/stray_atomic.sql': atomic }).writers.filter((key) => !declaredKeys.includes(key)), [
        'documents services/core/db/stray_atomic.sql p1', 'documents services/core/db/stray_atomic.sql p2', 'documents services/core/src/stray.ts Purger.purge',
        `memories ${ERASURE} erasureHelpers.erasePerson`, 'written_as_one services/core/src/stray.ts api.purge',
    ]);
});

test('a writer is named by every function around it: one in a local function of a declared writer\'s name is a writer of its own', () => {
    const route = readFileSync(join(REPO, ROUTE), 'utf8') + ['', 'export async function claimAside(db: Executor, projectId: string, entityId: string): Promise<void> {',
        '    const statement = () => db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id) VALUES (${projectId}, ${entityId})`);',
        '    await statement();', '}', ''].join('\n');
    assert.deepEqual(plantedCensus({ [ROUTE]: route }).writers.filter((key) => !declaredKeys.includes(key)), [`entity_identity ${ROUTE} claimAside>statement`]);
});

test('a write the index resolves, of any module but what is left out, is read, named by its call: a suite\'s by gate 2\'s rule', () => {
    const rows = [...indexRows(), { table: 'memories', mode: 'write', file: STAGES, line: 1 }, { table: 'memories', mode: 'read', file: ROUTE, line: 1 },
        { table: 'memories', mode: 'write', file: 'services/core/src/repositories/documentStages.test.ts', line: 1 }];
    assert.deepEqual(plantedCensus({}, [], rows).writers.filter((key) => !declaredKeys.includes(key)), ['memories services/core/src/repositories/documentStages.ts the module'],
        'a write of a module read, neither a read nor the write of a suite left out');
    const oneLine = "import { documents } from './schema/core-hierarchy.ts';\nexport const arrowOneLine = (db) => db.insert(documents).values({});\n";
    const stray = 'services/core/src/stray.ts';
    const found = plantedCensus({ [stray]: oneLine }, [], [...indexRows(), { table: 'documents', mode: 'write', file: stray, line: 2 }, { table: 'documents', mode: 'write', file: stray, line: 9 }]);
    assert.deepEqual(found.writers.filter((key) => !declaredKeys.includes(key)), [`documents ${stray} arrowOneLine`]);
    assert.deepEqual(staleRows(found.files, [{ table: 'documents', mode: 'write', file: stray, line: 9 }]), [`${stray}:9`], 'a row past its file\'s end, named');
});

test('@lesson a suite and a fixture are left out by gate 2\'s rule, never by name: planted, each writes nothing of the census, and the same text in a module beside them is red', () => {
    const text = probe('INSERT INTO core.documents (document_id) VALUES (1)');
    const planted = ['services/core/src/repositories/strayWorld.test.ts', 'services/core/src/repositories/testing/strayWorld.ts', 'tools/sealed/testing/strayRows.ts',
        'packages/db/src/testing/strayRows.ts', 'tools/stray.test.ts'];
    assert.deepEqual(plantedCensus(Object.fromEntries(planted.map((file) => [file, text]))).writers.filter((key) => !declaredKeys.includes(key)), [], 'left out by rule');
    const beside = ['services/core/src/repositories/strayWorld.ts', 'services/core/src/repositories/testingWorld.ts', 'tools/sealed/strayRows.ts', 'tools/stray.tests.ts'];
    assert.deepEqual(plantedCensus(Object.fromEntries(beside.map((file) => [file, text]))).writers.filter((key) => !declaredKeys.includes(key)),
        beside.map((file) => `documents ${file} operator`).sort(), 'read as any module');
    assert.deepEqual(LEFT_OUT.filter(([file]) => bySuitesAlone(file)), [], 'none named that the rule leaves out');
    // A script is no module gate 2 reads the imports of: in a testing/ directory, it is read for what it names.
    assert.deepEqual(plantedCensus({ 'tools/clients/testing/stray.sh': '#!/bin/sh\npsql -X -c "SELECT 1"\n' }).named, ['tools/clients/testing/stray.sh: a client of a database']);
});

test('what is left out by name is the gate\'s, the emission, the index\'s, the identity bench\'s command, the restore\'s data step and the issuer of a release\'s check: one named and gone, writing or naming no more, is red; a folder named leaves out its SQL files', () => {
    assert.deepEqual([...new Set(LEFT_OUT.map(([, why]) => why))].sort(), ['bench', 'check', 'emission', 'gate', 'index', 'restore']);
    const [listed] = LEFT_OUT.find(([file]) => file === 'tools/db/service-role.ts')!;
    const gone = plantedCensus({}, [listed]);
    assert.deepEqual(leftOutFaults(gone.files, gone), [`${listed}: gone`]);
    const quiet = plantedCensus({ [listed]: 'export const nothing = 1;\n' });
    assert.deepEqual(leftOutFaults(quiet.files, quiet), [`${listed}: writes no more`]);
    // An SQL file named, and the folder of the oracle's cases: each gone is red. A case of the folder's own is left out by it, the oracle reading
    // and pinning each (tools/db/oracle.test.ts); one deeper, of another ending, or beside the folder is not.
    const sqlGone = plantedCensus({}, ['tools/db/verify.sql']);
    assert.deepEqual(leftOutFaults(sqlGone.files, sqlGone), ['tools/db/verify.sql: gone']);
    const casesGone = plantedCensus({}, [...TREE.keys()].filter((file) => file.startsWith('tools/db/oracle-cases/')));
    assert.deepEqual(leftOutFaults(casesGone.files, casesGone), ['tools/db/oracle-cases/: gone']);
    const beside = ['tools/db/oracle-cases/ops/purge.sql', 'tools/db/oracle-cases/purge.psql', 'tools/db/oracle-cases/purge.SQL', 'tools/db/oracle-cases.sql'];
    assert.deepEqual(plantedCensus(Object.fromEntries(['tools/db/oracle-cases/r9.broken.sql', 'tools/db/oracle-cases/.sql', ...beside].map((file) => [file, 'DELETE FROM core.documents WHERE true;\n']))).named,
        beside.map((file) => `${file}: ${UNREAD_SQL}`).sort());
});

test('green: a comment that only names a write, a SELECT ... FOR UPDATE, prose, a MERGE\'s own DELETE and a table of no person write nothing', () => {
    const found = plantedCensus({ 'services/core/src/stray.ts': [
        "import { sql } from 'drizzle-orm';",
        "// UPDATE core.documents SET tags = '{}' -- a comment names it, and writes nothing.",
        "/* DELETE FROM core.memories */",
        "export const locked = (db) => db.execute(sql`SELECT 1 FROM core.documents WHERE true FOR UPDATE SKIP LOCKED`);",
        "export const noKey = (db) => db.execute('SELECT 1 FROM core.passages FOR NO KEY UPDATE');",
        "export const prose = (path) => { console.log('DELETE ' + path); return ['could not insert into the index', 'merge into main failed',",
        "    'copy files from the archive', 'truncate text', 'cannot update records set by another process', 'UPDATE']; };",
        "export const merged = (db) => db.execute(sql`",
        "    MERGE INTO core.projects AS t USING (SELECT 1 AS id) AS s ON t.project_id = s.id",
        "    WHEN MATCHED THEN DELETE",
        "`);",
        "export const elsewhere = (db) => db.execute(sql`UPDATE pg_class SET relacl = NULL WHERE false`);",
        "export const report = (n, m, cmd) => [`${n} core.passages rewritten, ${m} core.memories cleared`, `(${n} core.documents locked)`,",
        "    `${cmd} core.documents: no such command`, `insert ${n} core.memories rows`];",
    ].join('\n'), 'services/core/db/stray.sql': '-- INSERT INTO core.passages VALUES (1)\nSELECT 1 FROM core.passages FOR UPDATE;\n' });
    assert.deepEqual([found.writers, found.unresolved], [BASE.writers, BASE.unresolved]);
});
