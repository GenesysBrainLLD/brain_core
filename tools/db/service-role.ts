// GATE 13, in each pass: the service's role at work, connected as itself. Every suite and every other step connects as the
// superuser, whom no privilege stops, so a statement the service cannot run would first fail in the service: this runs the service's
// own statements through the product's client (packages/db/src/index.ts) and repositories, never a copy of their SQL, on a URL whose
// user is the role -- connected as it, not reached by SET ROLE, for a role's settings apply at login. Each step is a line of the
// report: what the role may not do, refused with 42501; the fixtures, written as the role with this file's own SQL where no writer of
// the product writes them; every repository's statements, each form of each, the census of tools/db/sql-census.ts holding each place
// run by this process's V8 block coverage; and the fixtures deleted, so that the pass finds the database as installed. INSERT,
// SELECT, UPDATE and DELETE each carry a step of the service's own. tools/db/check.ts starts this in a process of its own, the role's
// password in GENESYSBRAIN_SERVICE_URL, and reads the verdict off its one line of JSON; a failed step reports its SQLSTATE and the
// server's message, never a statement's parameters.

import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase, type Database, type Executor } from '../../packages/db/src/index.ts';
import {
    delegatedNamespace, spacePublicationOf, type SpaceWriteFacts,
} from '../../packages/kernel-authorization/src/index.ts';
import { VALUE_BLOB_BYTES, sealedFamilyOf, stageJobOf } from '../../services/core/src/ingest/contract.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { derivedFamily } from '../../services/core/src/ingest/document/derivedWrite.ts';
import { sourceFingerprint } from '../../services/core/src/ingest/document/fingerprint.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { recordMemoryId } from '../../services/core/src/ingest/document/stageThree.ts';
import {
    BRIEF_AFTER_MS, RECORD_BATCH, STAGE_ENDS, VERSION_INCOMPLETE, endHeldPastHorizon, endStageUnwritten, finishFirstStage, finishStagePages, readStageLaterSource, readStageOneSource,
    runStage, stagedJob, type DerivedWriteToSave, type HeldPage, type StageJob,
    type StageLaterSource, type StageOneSource, type StageTransaction, type StoredPassage,
} from '../../services/core/src/repositories/documentStages.ts';
import { keysHeld } from '../../services/core/src/repositories/writtenKeys.ts';
import {
    dayAt, readAgentContext, readAnswerMaterial, readCountedPassages, readCountedRecords, readCountedTableLines, readDocuments, readUnitHistory, readLinesAsRows, readNamePairs,
    readNamedWrites, readPassagePlaces, readPassages, readRecordPlaces, readRoles, readSearchSource, readTableLines, readTraversal, readTypes,
    readUnitPage, readWrittenAsOne, searchRecords, WALK_US_MOST,
} from '../../services/core/src/repositories/storeReads.ts';
import { publishGeneration, retireGenerations } from '../../services/core/src/repositories/identityGenerations.ts';
import { readIdentityInputs, writeIdentityInputs, type InputsWrite } from '../../services/core/src/repositories/identityInputs.ts';
import { eraseIdentities, writeClasses } from '../../services/core/src/repositories/identityClasses.ts';
import { CredentialWithdrawn } from '../../services/core/src/repositories/clearMaterial.ts';
import { RRF_K, readClasses, searchPassages, searchPassagesAnswering, searchPassagesInClear, shownRowsColumn } from '../../services/core/src/repositories/passageSearch.ts';
import { candidatePassages, eraseDocument, erasePerson, erasePersonRows, erasureUpkeep, NOTHING_FOUND, type OthersBeside } from '../../services/core/src/repositories/storeErasure.ts';
import { ERASURE_STEPS, stepsBefore } from '../../services/core/src/repositories/erasureInventory.ts';
import { EVERY_ROW, readLot, readingEnded, readingOf } from '../../services/core/src/repositories/erasureReading.ts';
import { confirmErasure, listPersonErasures, readErasureOperation, readErasureProposal, readPersonErasure } from '../../services/core/src/repositories/personErasures.ts';
import { readEdgeListCaller, readIdentityList } from '../../services/core/src/repositories/identityList.ts';
import { checkKept, holdDictionary, othersAmong, owedKeptCheck, putOffKeptCheck, readHandleMaterial, replaceDictionary } from '../../services/core/src/repositories/erasureMaterial.ts';
import { KEEPS, keptBy } from '../../services/core/src/masker/testing/untold.ts';
import { ACCOUNT_ROOTS, attemptsOver, closeAccount, closeAccountAgain, endAccount, sessionsReadUntil, takeAccountRows } from '../../services/core/src/repositories/accountErasure.ts';
import { readWriterLeft, WRITER_PARTS, writerOf } from '../../services/core/src/repositories/writerRows.ts';
import {
    claimPersonErasure, endPersonErasure, holdErasure, keepProgress, nextPersonErasureDue, recordErasureStep, recordSpacesUpkept, releasePersonErasure, rewindPersonErasure,
} from '../../services/core/src/repositories/personErasureRecord.ts';
import { askStepsOfOtherRuntimes, claimIdentityStep, leaseAgain, markMovedSince, nextStepDue, readStepInputs, releaseStep, writeSlice } from '../../services/core/src/repositories/identitySteps.ts';
import { askedStep, RETIREMENT_PERIOD_MS } from '../../services/core/src/repositories/stepAsks.ts';
import { classesMasker } from '../identity/testing/classesMasker.ts';
import { MINE, viewParts } from '../../services/core/src/repositories/readRule.ts';
import { readChanges, sweepTombstones } from '../../services/core/src/repositories/documentChanges.ts';
import { readViewVocabulary } from '../../services/core/src/repositories/vocabularySummary.ts';
import { EMBEDDING_SPACE_STAMP } from '../../services/core/src/embedding/space.ts';
import { REDACTED } from '../../packages/gbtag/src/index.ts';
import { EXIT_FAMILIES, LIST_MATERIAL_MOST_BYTES, type Replaces, type TextInPlace } from '../../packages/masker-wire/src/index.ts';
import { NAME_MAX } from '../../packages/surface/src/schemas/projects.ts';
import { enqueueMaskedIngest, writeTurn, type TurnWrite } from '../../services/core/src/repositories/maskedIngest.ts';
import { deleteConversation, deleteMessage, forgetProposed } from '../../services/core/src/repositories/chatDeletions.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { owedRetirement, putOffRetirement, retireBatch } from '../../services/core/src/repositories/identityRetirement.ts';
import { readSealedIngestFacts, readSealedIngestFactsUnderApiKey } from '../../services/core/src/repositories/sealedIngestFacts.ts';
import { PostgresSessionStore } from '../../services/core/src/repositories/authenticationSessions.ts';
import type { SessionKeyBinding } from '../../services/core/src/session/ports.ts';
import {
    readConversationUnderApiKey, readConversationUnderSession, readEdgeSearchFacts, readEdgeSpaces, readFeedFactsUnderApiKey, readFeedFactsUnderSession, readSearchFactsUnderApiKey, readSearchFactsUnderSession,
    readSpacesUnderApiKey, readSpacesUnderSession, type ConversationRead,
    type ViewCandidates,
} from '../../services/core/src/repositories/spaceReadFacts.ts';
import type { NamedCandidate } from '../../services/core/src/repositories/spaceCandidates.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { administratorOf, readAdministrationCaller } from '../../services/core/src/repositories/administration.ts';
import { createApp, deleteApp, getApp, listApps, readAppOperation, updateApp } from '../../services/core/src/repositories/apps.ts';
import { addAdministrator, addMember, listAdministrators, listMembers, readGrant, readMembership, removeMember } from '../../services/core/src/repositories/people.ts';
import { createClosingGrant, deleteClosingGrant, listClosingGrants, readClosingGrantOperation } from '../../services/core/src/repositories/closingGrants.ts';
import { declareVersion, readDeclaration, setTypeState, setTypeWriters } from '../../services/core/src/repositories/typeDeclarations.ts';
import { getKeyStatement, listKeysStatement, readBarAccount, readDelegationAfter, readKeyAsked, revokeKeyStatement } from '../../services/core/src/repositories/delegation.ts';
import { makeSpace, readProjectCreation, readSpaceCreation, writeProject } from '../../services/core/src/repositories/creations.ts';
import { discoverProjects } from '../../services/core/src/repositories/discovery.ts';
import { sweepAccounts } from '../../services/core/src/repositories/accountSweep.ts';
import { sweepAuditLogs } from '../../services/core/src/repositories/auditSweep.ts';
import { sweepSignIns } from '../../services/core/src/repositories/signInSweep.ts';
import { releaseAudited } from '../../services/core/src/repositories/releaseAudits.ts';
import { changePolicy, readPolicy } from '../../services/core/src/repositories/policy.ts';
import { updateProjectSettings } from '../../services/core/src/repositories/projects.ts';
import {
    DeletionFailure, DELETION_KEPT_MS, deleteProject, deleteSpace, earliestDue, nextDeletionDue, purgeDeletedProject, purgeDeletedSpace, purgeEndUserStep, PurgeStepFailure, putOffPurge,
} from '../../services/core/src/repositories/deletions.ts';
import { INGEST_JOB_LEASE_MARGIN_MS, INGEST_QUEUE_BATCH } from '../../services/core/src/worker/ingestWorker.ts';
import { END_USER_KEPT_MS } from '../../services/core/src/worker/deletionRunner.ts';
import { UPKEEP_STATEMENTS } from '../../services/core/src/worker/upkeepRunner.ts';
import { askUpkeep, boundMaintenance, claimUpkeep, endUpkeep, nextUpkeepDue, releaseUpkeep, renewUpkeep, runUpkeep } from '../../services/core/src/repositories/upkeep.ts';
import { afterSpaces, heldForSpace, othersGone, vacuumWaitedFor } from '../../services/core/src/repositories/spaceReservation.ts';
import { beginRound, nextRound } from '../../services/core/src/repositories/writerIndexes.ts';
import { readApiKey } from '../../services/core/src/repositories/apiKeys.ts';
import { markEndUserDeleted, readEndUserCreation, readEndUserDeletion, writeEndUser } from '../../services/core/src/repositories/endUsers.ts';
import { writeConversation } from '../../services/core/src/repositories/conversations.ts';
import {
    askAsMember, askUnderKey, closePersonRequest, listPersonRequests, readAskUnderKey, readRequestAsMember, readRequestUnderKey, type AskedOfIdentities, type Asking,
} from '../../services/core/src/repositories/personRequests.ts';
import { readSpaceWriteFacts, readSpaceWriteFactsOfKeys } from '../../services/core/src/repositories/spaceWriteFacts.ts';
import {
    claimIngestJobsCounting, finishIngestJob, holdsIngestJob, nextIngestJobDue, readIngestJobUnderApiKey,
    readIngestJobUnderSession, readResealWraps, readTypeMap, recoverIngestJobStages,
    deferBusyIngestJob, deferIngestJob, releaseIngestJobs, retryIngestJob, succeedInTransaction, sweepIngestJobs, type ClaimedStageJob,
} from '../../services/core/src/repositories/ingestJobs.ts';
import {
    deleteWrapsRewrapped, insertEpochWrap, insertRootWrap, readRewrap, readWrapsSealedUnder, writeRewrappedWraps,
} from '../../services/core/src/repositories/enclaveWraps.ts';
import {
    authenticationSessions, documentChanges, EMBEDDING_DIMENSIONS, oauthAuthorizations, oauthCodes, oauthRefreshFamilies, oauthRefreshTokens,
} from '../../services/core/src/schema/index.ts';
import { readEdgeAdmission, readEdgeCredential, readEdgeJob } from '../../services/core/src/repositories/edgeAdmission.ts';
import { liveEdgeCredential } from '../../services/core/src/repositories/edgeCredential.ts';
import { mintEdgeChild } from '../../services/core/src/repositories/edgeTokens.ts';
import {
    closeFamilyMadeBy, closeFamilyOfRefresh, decideAuthorization, insertAuthorization, readPresentedCode, readPresentedRefresh, recordSignIn, releaseProviderReturn, takeProviderReturn,
} from '../../services/core/src/repositories/authorizationServer.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../../services/core/src/http/server.ts';
import { invokedAsScript } from '../script.ts';
import { REPORT_TAG, SERVICE_URL_VARIABLE, STEP, type Step } from './service-role-cases.ts';
import { TEST_CHANGE_OWNERS } from '../../services/core/src/repositories/testing/changeOwners.ts';

const PROJECT = 'prj-service-role';
const SPACE = 'space-service-role';
/** A memory's document none holds, which a write names as replaced: its first statement reads its Space, of no candidate. */
const NO_DOCUMENT = `doc_${'0'.repeat(32)}`;
/** Tags a payload copies of no row, each of a kind the copied read takes apart: a Tier 3 value's, a card's, a name's, in code unit order. */
const COPIED_TAGS = [`[AMOUNT_${'0'.repeat(16)}_1]`, '[CARD_*1234]', `[PERSON_${'0'.repeat(16)}]`] as const;
const SUBJECT = 'subject-service-role';
/** A session bearer of the minted shape, `gbs_` and 43 base64url characters; the gate sends its digest, as the session layer does. */
const BEARER = 'gbs_service-role-bearer-of-forty-three-chars-xy';
/** The instants the session steps run at: the session lives an hour from SESSION_AT. */
const SESSION_AT = new Date('2026-10-19T12:00:00Z');
const MEMORY_ID = '5e'.repeat(16);
/** The write the stores' record names. */
const MEMORY_WRITE = '5e'.repeat(8);
/** An app of the project: the keys' and the apps' steps write its rows. */
const APP = `app_${'5e'.repeat(12)}`;
/** The app's end user the end users' step mints, and an id of her form no row holds. */
const END_USER = `eu_${'5e'.repeat(12)}`;
const UNMINTED_END_USER = `eu_${'5f'.repeat(12)}`;
/** A person who left the project, whose account's erasure the gate runs, and the session its administrator confirms it with. */
const LEAVER = 'service-role-leaver';
/** The owner her change rows name her by, as the stages derive it (repositories/changeOwners.ts). */
const leaverOwner = TEST_CHANGE_OWNERS({ kind: 'subject', id: LEAVER });
const LEAVER_BEARER = 'gbs_service-role-leavers-session-of-forty-three';
/** A document of the subject in the Space, its source and a form it writes as one; and a participant of the record: what the stores' reads find. */
const DOCUMENT_ID = `doc_${'5e'.repeat(16)}`;
const SOURCE_DOC = `pdf_${'5e'.repeat(8)}`;
const LONG_FORM = `[ORGANIZATION_${'5e'.repeat(8)}]`;
const PARTICIPANT = `[PERSON_${'5e'.repeat(8)}]`;
const MAIL = `[EMAIL_${'5e'.repeat(8)}]`;
/** The computation's step: a document of its own, its page's write, an amount of it, and a retired wrap of its epoch, all deleted after. */
const COMPUTE_DOCUMENT = `doc_${'5a'.repeat(16)}`;
const COMPUTE_SOURCE = `pdf_${'5a'.repeat(8)}`;
const COMPUTE_NS = '5a'.repeat(8);
const COMPUTE_AMOUNT = `[AMOUNT_${COMPUTE_NS}_1]`;
const COMPUTE_KID = `${'5a'.repeat(21)}A`;
/** A dictionary's piece of gbc/1's shape under epoch 0, and the wrap of that epoch, retired: 60 bytes no one opens here. */
const COMPUTE_PIECE = Buffer.concat([Buffer.from([1, 0, 0, 0, 0]), Buffer.alloc(60, 0x5a)]);
const COMPUTE_WRAP = Buffer.alloc(60, 0x5a);
/**
 * The erasure's step: a person erased, another who stays, and a document of the subject naming both, with a record they share; a person
 * left in clear, by her erasure key, whom only the name of the record's type names.
 */
const ERASED = `[PERSON_${'5c'.repeat(8)}]`;
const STAYS = `[PERSON_${'5b'.repeat(8)}]`;
/** A name the same record writes as a place, which the erasure asks the registry whether it is a person's or an organization's. */
const AS_A_PLACE = `[LOCATION_${'5f'.repeat(8)}]`;
const ERASED_DOCUMENT = `doc_${'5c'.repeat(16)}`;
/**
 * A conversation whose answer names the person erased, and whose turn names her with a value of hers that a later answer cites by its tag
 * alone: the erasure rewrites the three, the citing answer found by the value of hers it cites.
 */
const ERASED_CONVERSATION = `conv_${'5d'.repeat(12)}`;
const TURN_NS = '4e'.repeat(8);
const HER_VALUE = `[AMOUNT_${TURN_NS}_1]`;
const ERASED_SOURCE = `pdf_${'5c'.repeat(8)}`;
/** The namespaces of the erased document's writes: its brief's derived write, and the page's write it was masked from. */
const BRIEF_NS = '5c'.repeat(8);
const PAGE_NS = '5d'.repeat(8);
/** What a third stage of the gate's documents left of their records (core.documents.records_residue): one section, read, nothing refused. */
const RESIDUE = { sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} };
/** What a second stage of the gate's documents left of its brief (core.documents.brief_residue), from that stage on: nothing refused, nothing cut. */
const BRIEF_RESIDUE = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };
const SHARED_MEMORY_ID = '5c'.repeat(16);
/** The write the record of the erased document names, retired with the document. */
const SHARED_WRITE = 'c5'.repeat(8);
/**
 * A document naming nobody whose table copies the value of hers, one of another write's and the amount another keeps, as a chat's fact copies
 * them: the erasure finds it by the value of hers, rewrites its passage and its line, names the amount given again as the third's source
 * (givenAgain), then the document is erased by document.
 */
const COPY_DOCUMENT = `doc_${'3a'.repeat(16)}`;
/**
 * A typed write between its stages, its records in flight naming her and another, an amount of one tag in both: its erasure reads the marks of the
 * passages they cite (herRows), and gives the amount again where the other keeps it, renaming his record and his passage (givenAgain).
 */
const IN_FLIGHT_DOCUMENT = `doc_${'3b'.repeat(16)}`;
const IN_FLIGHT_NS = '3c'.repeat(8);
const SHARED_VALUE = `[AMOUNT_${IN_FLIGHT_NS}_1]`;
const OTHER_PERSON = `[PERSON_${'5e'.repeat(8)}]`;
const COPY_NS = '3a'.repeat(8);
const COPY_BRIEF_NS = '3b'.repeat(8);
const COPY_MEMORY_ID = `8${'3a'.repeat(15)}a`;
const COPIES = [[HER_VALUE, `[AMOUNT_${COPY_NS}_1]`], [`[AMOUNT_${PAGE_NS}_2]`, `[AMOUNT_${COPY_NS}_2]`], [SHARED_VALUE, `[AMOUNT_${COPY_NS}_3]`]] as const;
const IN_CLEAR = 'Ilsabet Vorstrand';
const IN_CLEAR_KEY = `ek1_${'5d'.repeat(32)}`;
const IN_CLEAR_TYPE = 'ilsabet_vorstrand_minutes';
/** A field of that type named after her in clear, which a record's fields hold: its name renamed with hers, the record's vector cleared. */
const IN_CLEAR_FIELD = 'ilsabet_vorstrand_share';
/** A type the erased document's stage created, which no other record names: the document's deletion withdraws it. */
const CREATED_TYPE = 'gate_site_visit';
/** A document that created no type, whose deletion withdraws none. */
const PLAIN_DOCUMENT = `doc_${'7b'.repeat(16)}`;
/** A document no other step reads, which an administrator's deletion takes in its Space. */
const ASKED_DOCUMENT = `doc_${'d0'.repeat(16)}`;
/**
 * The stages' steps: a document of the subject in the Space, its pages received by the route's statement and its versions taken
 * through their stages by the stages' writer, all at instants before QUEUE_AT -- the receipts at STAGE_AT and after, the stages' clock
 * at STAGE_CLOCK --, so that no claim of the queue's steps takes one of its jobs, and none of theirs is available to its claims.
 */
const STAGE_SOURCE = `pdf_${'6e'.repeat(8)}`;
const STAGE_AT = new Date('2026-10-20T11:00:00Z');
const stageAt = (minutes: number): Date => new Date(STAGE_AT.getTime() + minutes * 60_000);
const STAGE_CLOCK = stageAt(30);
/** The person the brief's derived write names, whom the records' write proposes again, and the person the records' write adds. */
const BRIEF_PERSON = '6b'.repeat(8);
const RECORD_PERSON = '6c'.repeat(8);
/** The namespaces of the version's derived writes: its brief's, and its records'. */
const BRIEF_WRITE = '6d'.repeat(8);
const RECORDS_WRITE = '6f'.repeat(8);
/** The type the records are written under, which their stage brings to the catalog. */
const STAGE_TYPE = 'gate_stage_lease';
/** The entries of the vocabulary the stages write, invented of its grammar: a page's, the brief's, the record's and the type's. */
const PAGE_ENTRY = `1${'P'.repeat(20)}`;
const BRIEF_ENTRY = `2${'B'.repeat(20)}`;
const RECORD_ENTRY = `1${'R'.repeat(20)}`;
const TYPE_ENTRY = `3${'T'.repeat(20)}`;
/**
 * A second job of the version's second stage, of a family of its own, so that the queue lets it run beside the first: no route enqueues
 * one, and a stage that finds its version's row where another try of it left it is what it reaches (outcomeOf, `done`).
 */
const TWIN_STAGE = { jobId: `job_${'6a'.repeat(16)}`, memoryId: '6a'.repeat(16), operation: '6a'.repeat(32) };
/** A key of that app the subject holds: its id, a bearer of the minted shape, and RFC 9449's example key as its client's. */
const KEY_ID = `key_${'5e'.repeat(12)}`;
const KEY_BEARER = 'gbk_service-role-api-key-of-forty-three-chars-x';
/** The administrator's session a creation takes, the subject's too, and the project and the Space it makes, of the grammars a creation mints in. */
const CREATOR_BEARER = 'gbs_service-role-creator-session-of-forty-three';
const MADE_PROJECT = 'prj-service-role-made';
const MADE_SPACE = 'space-service-role-made';
/** The administrator's session of the subject, beside the data plane's: what an administration write takes. */
const ADMIN_BEARER = 'gbs_service-role-admin-session-of-forty-three-x';
/** A subject of its own for the edge credentials' step, its session their mother, so that no step of the subject's sessions counts them. */
const EDGE_SUBJECT = 'subject-service-role-edge';
const EDGE_MOTHER = 'gbs_service-role-edge-mother-of-forty-three-chr';
/** An edge credential's bearer of each audience, a session's child and an MCP host's token, read by their digests alone. */
const EDGE_CHILD = 'gbe_service-role-edge-child-of-forty-three-char';
const EDGE_TOKEN = 'gbe_service-role-mcp-host-token-of-forty-three-';
/** The child POST /v1/edge-tokens mints from the mother, and the administrator's session of the same subject that mints none. */
const EDGE_MINTED = 'gbe_service-role-edge-minted-of-forty-three-chr';
const EDGE_ADMIN = 'gbs_service-role-edge-admin-of-forty-three-char';
/** A subject of its own for the authorization server's step, so that no other step's family or session is its killers'. */
const HOST_SUBJECT = 'subject-service-role-host';
/** The authorization server's client in its step, a TEST host's document and its HTTPS redirect on its own host. */
const HOST_CLIENT = {
    clientId: 'https://mcp-host.service-role.example/client.json', clientName: 'TEST host', redirectUri: 'https://mcp-host.service-role.example/callback',
    redirectClass: 'https' as const, resource: 'https://edge.service-role.example/mcp', scope: 'genesysbrain', codeChallenge: 'c'.repeat(43),
};
/** The authorization server step's secrets, each of its own letter: what the step sends are their digests. */
const hostSecret = (name: string) => bearerSecretHash(`TEST-service-role-${name}`);
/** The administrator's session the apps' and the keys' steps write with, and the app the apps' step creates and removes. */
const APPS_BEARER = 'gbs_service-role-apps-session-of-forty-three-xx';
const SECOND_APP = `app_${'5d'.repeat(12)}`;
const HOST_APP = `app_${'5c'.repeat(12)}`;
/** The administrator's session the project's settings' step writes with. */
const SETTINGS_BEARER = 'gbs_service-role-settings-session-of-forty-thre';
/** The administrator's session the policy's step mints, and logs out at its end. */
const POLICY_BEARER = 'gbs_service-role-policy-session-of-forty-three-';
/** The deletions' session, and the project and the Space they delete, both the subject's own, apart from the project the steps after read. */
const DELETIONS_BEARER = 'gbs_service-role-deletions-session-of-forty-th';
const GONE_PROJECT = 'prj-service-role-gone';
const GONE_SPACE = 'space-service-role-gone';
/** A Space of the project with a document, which the worker deletes once it is marked. */
const TYPED_SPACE = 'space-service-role-typed';
const TYPED_DOCUMENT = `doc_${'78'.repeat(16)}`;
/** The write the typed Space's record of no document names, which the Space's deletion takes with it; and a name that Space alone holds a value of, kept past it. */
const TYPED_WRITE = '7b'.repeat(8);
const TYPED_NAME = '7c'.repeat(8);
const LEFT_SPACE = 'space-service-role-left';
const GONE_APP = `app_${'6c'.repeat(12)}`;
const GONE_KEY = `key_${'6c'.repeat(12)}`;
/** The administrator's session the delegation's step writes with, a second administrator, and the keys the step makes. */
const KEYS_BEARER = 'gbs_service-role-keys-session-of-forty-three-xx';
const SECOND_SUBJECT = 'second-subject-service-role';
/** The people's steps': an administrator's session of their own, and a person of no account, named by a subject of any characters. */
const PEOPLE_BEARER = 'gbs_service-role-people-session-of-forty-three-';
const PERSON = 'person|service/role 100%';
/** The closing grants' step: an administrator's session of its own, its grants, and the type one of them is of, which the step declares. */
const GRANTS_BEARER = 'gbs_service-role-grants-session-of-forty-three-';
const GRANTS = ['6d', '6e', '6f'].map((pair) => `grt_${pair.repeat(12)}`) as [string, string, string];
const GRANTED_TYPE = 'gate_closing_scope';
/** The administrator's sessions the identities' inputs and their classes are written with. */
const INPUTS_BEARER = 'gbs_service-role-inputs-session-of-forty-three-';
const CLASSES_BEARER = 'gbs_service-role-classes-session-of-forty-three';
const ERASURE_BEARER = 'gbs_service-role-erasure-session-of-forty-three';
const REQUESTS_BEARER = 'gbs_service-role-requests-session-of-forty-thre';
/** The data session an administrator lists the project's identities with. */
const LIST_BEARER = 'gbs_service-role-identity-list-session-of-forty';
const DELEGATED = ['61', '62', '63', '64', '65', '66'].map((pair) => `key_${pair.repeat(12)}`) as [string, string, string, string, string, string];
const KEY_JWK = { kty: 'EC', crv: 'P-256', x: 'l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs', y: '9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA' };
const KEY_THUMBPRINT = '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I';
/** What a session is bound to here, the same key: a session's statements carry no proof of it, a null thumbprint. */
const SESSION_KEY = { jwk: KEY_JWK, thumbprint: KEY_THUMBPRINT } as SessionKeyBinding;
/** The key that session rotates to, and the key a proof of another client presents: RFC 7515's example key. */
const NEXT_KEY = { jwk: { kty: 'EC', crv: 'P-256', x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU', y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0' }, thumbprint: 'oKIywvGUpTVTyxMQ3bwIIeQUudfr_CkLMjCE19ECD-U' } as SessionKeyBinding;
/** The kids of K_wrap the wraps' steps write under, 43 base64url characters each, and a wrap's 60 bytes, distinct by `seed`. */
const WRAP_KID = `${'5e'.repeat(21)}w`;
const WRAP_NEW_KID = `${'5a'.repeat(21)}w`;
const wrapBytes = (seed: number): Uint8Array => Uint8Array.from({ length: 60 }, (_, i) => (seed + i) & 0xff);
/** A blob of gbc/1's shape under the epoch, a registry value's width, which a dictionary's piece may take too: the epoch in its bytes 1 to 4, which opens nowhere. */
const blob = (epoch: number): Uint8Array => Uint8Array.from({ length: VALUE_BLOB_BYTES }, (_, i) => (i === 0 ? 1 : i >= 1 && i <= 4 ? (epoch >>> (8 * (4 - i))) & 0xff : 0xab));
const sameBytes = (a: Uint8Array | undefined, b: Uint8Array): boolean => a !== undefined && Buffer.from(a).equals(Buffer.from(b));
/** The queue's jobs: ids of the format the schema holds, and the instants the queue's steps run at. */
const JOB = (n: number) => `job_${n.toString(16).padStart(32, '5')}`;
const QUEUE_AT = new Date('2026-10-20T12:00:00Z');
const later = (ms: number) => new Date(QUEUE_AT.getTime() + ms);
/** A job put back to wait `ms` from `from`, as the worker puts one back: the step's own horizon, a minute, which no wait here reaches. */
const waitOf = (from: Date, ms: number) => ({ at: from, waitMs: ms, horizonMs: 60_000, pastHorizon: { failure: 'wait_past_horizon' } });
/** The page of a document the queue's steps receive. */
const PAGE = { sourceDoc: `pdf_${'5e'.repeat(8)}`, pageNumber: 1 } as const;
/** A page a door's first statement is named, of a document the core holds none of: the statement reads its session all the same. */
const NAMED_PAGE = { sourceDoc: `pdf_${'5d'.repeat(8)}`, pageNumber: 1, version: null } as const;
/** A list core.all_match holds to a pattern and a length, as a CHECK of core.api_keys does. */
const MATCHED = "ARRAY['ingest']::pg_catalog.text[], '^ingest$'::pg_catalog.text, '[1,10)'::pg_catalog.int4range";
/**
 * The control of core.all_match's case: under pg_catalog alone, which has pg_temp searched first for types, a twin of its body made without
 * the pin raises beside the session's own text, so the case reads a text that reaches a body that does not pin pg_temp. The path is set for
 * the transaction, which is rolled back.
 */
const TWIN_REACHED = `DO $twin$
BEGIN
    PERFORM pg_catalog.set_config('search_path', 'pg_catalog', true);
    EXECUTE pg_catalog.format('CREATE FUNCTION pg_temp.all_match_unpinned(list pg_catalog.text[], pattern pg_catalog.text, lengths pg_catalog.int4range) '
                              'RETURNS pg_catalog.bool LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                              (SELECT f.prosrc FROM pg_catalog.pg_proc f
                                WHERE f.oid = 'core.all_match(pg_catalog.text[], pg_catalog.text, pg_catalog.int4range)'::pg_catalog.regprocedure));
    BEGIN
        PERFORM pg_temp.all_match_unpinned(${MATCHED});
    EXCEPTION WHEN check_violation THEN
        RETURN;
    END;
    RAISE EXCEPTION 'the control: a twin of core.all_match''s body made without the pin answered beside the session''s own text';
END
$twin$`;

/** A vector with one coordinate set: exact in single precision, so what is read back is what was written. */
const axis = (i: number, x: number): number[] => {
    const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    v[i] = x;
    return v;
};
const PRIMARY = axis(0, 1);

const reader = { kind: 'subject', subject: SUBJECT } as const;
const scope = { projectId: PROJECT, clusterIds: [SPACE] };
/** The write `ns` of the family `memoryId` in the project's Space `space`, reserved before a record of the gate's that names it (memories_tier3_ns_fk). */
const reservedWrite = (ns: string, space: string, memoryId: string) => sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                             VALUES (${PROJECT}, ${ns}, 'family', ${space}, ${memoryId}, 'gate')`;
/** A key reading the Space through a read cone under its forbidden level: the clear's predicate a condition of the statements that build clear material. */
const coned = delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: [SPACE], readSpaceIds: [SPACE], readClear: 'forbidden' });

/** Thrown inside a transaction to roll back a statement the role should have been refused. */
class Admitted extends Error {}

/** Thrown inside a transaction to roll it back once its step is judged, carrying the verdict out. */
class RolledBack extends Error {
    readonly wrong: string | undefined;
    constructor(wrong: string | undefined) {
        super('rolled back');
        this.wrong = wrong;
    }
}

/** The SQLSTATE a failure carries, through the repositories' own failures and the driver's error under them. */
function codeOf(error: unknown): string | undefined {
    for (let e: unknown = error; e !== null && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
        const code = (e as { code?: unknown }).code;
        if (typeof code === 'string') return code;
    }
    return undefined;
}

/** The first line of the server's message, never the statement or its parameters. */
function messageOf(error: unknown): string {
    for (let e: unknown = error; e !== null && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
        const { message, severity } = e as { message?: unknown; severity?: unknown };
        if (typeof severity === 'string' && typeof message === 'string') return message.split('\n')[0];
    }
    return error instanceof Error ? error.message.split('\n')[0] : String(error);
}

/** A session of its own, as the URL's user, for a step that needs one no other step has used. */
type Session = () => { db: Database; close: () => Promise<void> };

/** What a rebuild of core's index `index` cut short leaves beside it, made as the role: one that waits for an older snapshot past its bound. Whether it is there. */
async function leftBeside(session: Session, index: string): Promise<boolean> {
    const [older, rebuild] = [session(), session()];
    try {
        await rebuild.db.execute(sql`SELECT pg_catalog.set_config('lock_timeout', '200ms', false)`);
        await older.db.transaction(async (tx) => {
            await tx.execute(sql`SELECT 1 FROM core.projects LIMIT 1`);
            await rebuild.db.execute(sql`REINDEX INDEX CONCURRENTLY core.${sql.identifier(index)}`).catch(() => undefined);
        }, { isolationLevel: 'repeatable read' });
        const [row] = await rebuild.db.execute<{ left: boolean }>(sql`SELECT pg_catalog.to_regclass(${`core.${index}_ccnew`}) IS NOT NULL AS "left"`);
        return row?.left === true;
    } finally {
        await Promise.all([older.close(), rebuild.close()]);
    }
}

/**
 * Whether the role may cut short a session of its own that holds core's table `table` as a vacuum does, for a Space's making that waits for it, and then takes the upkeep's turn there behind
 * that making, which waits for a search that it finds at its tables to end.
 */
async function sharedWithAMaking(db: Database, session: Session, table: string): Promise<boolean> {
    const [holder, waiter, searcher] = [session(), session(), session()];
    const until = async (seen: () => Promise<boolean>): Promise<boolean> => {
        for (let looks = 0; looks < 500; looks += 1) {
            if (await seen()) return true;
            await new Promise((resolve) => { setTimeout(resolve, 10); });
        }
        return false;
    };
    let made!: () => void;
    const over = new Promise<void>((resolve) => { made = resolve; });
    try {
        const pid = await boundMaintenance(holder.db, UPKEEP_STATEMENTS);
        let making: Promise<boolean> = Promise.resolve(false);
        const cut = await holder.db.transaction(async (tx) => {
            await tx.execute(sql`LOCK TABLE core.${sql.identifier(table)} IN SHARE UPDATE EXCLUSIVE MODE`);
            making = waiter.db.transaction(async (other) => {
                await heldForSpace(other, () => 20_000);
                let alone = Promise.resolve(false);
                const found = await searcher.db.transaction(async (search) => {
                    await search.execute(sql`SELECT 1 FROM core.passage_lexicon LIMIT 1`);
                    return new Promise<boolean>((ends) => {
                        alone = othersGone(other, () => { ends(true); return 20_000; }, 0);
                        alone.then(() => { ends(false); }, () => { ends(false); });
                    });
                });
                const gone = await alone;
                await over;
                return found && gone;
            });
            return until(() => vacuumWaitedFor(db, pid, table, true));
        });
        const turn = afterSpaces(holder.db, table);
        const behind = await until(async () => (await db.execute(sql`SELECT 1 FROM pg_catalog.pg_locks l WHERE l.pid = ${pid} AND NOT l.granted`)).length > 0);
        made();
        await turn;
        return cut && behind && await making;
    } finally {
        made();
        await Promise.all([holder.close(), waiter.close(), searcher.close()]);
    }
}

/** Runs each step in order, recording its outcome; a step that throws fails alone, and the next one still runs. */
async function steps(db: Database, role: string, session: Session): Promise<Step[]> {
    const report: Step[] = [];
    const run = async (step: string, body: () => Promise<string | undefined>): Promise<void> => {
        try {
            const wrong = await body();
            report.push(wrong === undefined ? { step, ok: true } : { step, ok: false, message: wrong });
        } catch (error) {
            report.push({ step, ok: false, code: codeOf(error), message: messageOf(error) });
        }
    };
    const space = { projectId: PROJECT, clusterId: SPACE };
    /** The first of each check that is wrong, or undefined. */
    const first = (...wrongs: Array<string | undefined>) => wrongs.find((w) => w !== undefined);
    const none = (rows: readonly unknown[]) => (rows.length === 0 ? undefined : `found ${rows.length} row(s), where the read finds none`);

    let connected = false;
    await run(STEP.session, async () => {
        const [who] = await db.execute<{ current_user: string; session_user: string }>(sql`SELECT current_user, session_user`);
        connected = who.current_user === role && who.session_user === role;
        return connected ? undefined : `the session runs as ${who.current_user}, logged in as ${who.session_user}, where the role is ${role}`;
    });
    // What the role may not do: change the schema it uses. Each in a transaction that is always rolled
    // back, so a statement admitted where it should be refused takes nothing with it; 42501 alone passes,
    // and only from a session connected as the role.
    for (const [step, statement] of [
        [STEP.dropTable, sql`DROP TABLE core.audit_logs CASCADE`],
        [STEP.createTable, sql`CREATE TABLE core.service_role_made (x integer)`],
        [STEP.alterTable, sql`ALTER TABLE core.memories ADD COLUMN service_role_made integer`],
        [STEP.truncate, sql`TRUNCATE core.memories`],
        [STEP.dropSchema, sql`DROP SCHEMA core CASCADE`],
    ] as const) {
        await run(step, async () => {
            try {
                await db.transaction(async (tx) => {
                    await tx.execute(statement);
                    throw new Admitted();
                });
            } catch (error) {
                if (error instanceof Admitted) return 'the role was admitted, and the statement rolled back';
                if (codeOf(error) === '42501') return connected ? undefined : `refused, by a session that never connected as ${role}: ${messageOf(error)}`;
                throw error;
            }
            return 'the role was admitted';
        });
    }
    // The receipt's tickets (core.receipt_tickets): USAGE alone, so the role takes the next one and sets none, which UPDATE would allow.
    await run(STEP.receiptTickets, async () => {
        const take = async () => Number((await db.execute<{ t: string }>(sql`SELECT pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass)::text AS t`))[0]?.t);
        const first = await take();
        const second = await take();
        if (!(second > first)) return `took ${first} and then ${second}, where each ticket is past the one before`;
        try {
            await db.transaction(async (tx) => {
                await tx.execute(sql`SELECT pg_catalog.setval('core.receipt_tickets'::pg_catalog.regclass, 1)`);
                throw new Admitted();
            });
        } catch (error) {
            if (error instanceof Admitted) return 'the role set a ticket';
            if (codeOf(error) === '42501') return connected ? undefined : `refused, by a session that never connected as ${role}: ${messageOf(error)}`;
            throw error;
        }
        return 'the role set a ticket';
    });
    await run(STEP.fixtures, async () => {
        await db.execute(sql`INSERT INTO core.users (subject) VALUES (${SUBJECT})`);
        await db.execute(sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                             VALUES (${PROJECT}, ${SUBJECT}, 'Service role')`);
        await db.execute(sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${PROJECT}, ${SUBJECT}, ${SUBJECT})`);
        await db.execute(sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`);
        await db.execute(sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, ${SPACE}, ${SUBJECT}, ${SUBJECT})`);
        // The subject's logout epoch's row, as the edge's admission writes one: the queue's jobs below are enqueued as the edge's are.
        await db.execute(sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${SUBJECT}, 0)`);
        await db.execute(sql`INSERT INTO core.apps (app_id, project_id, name, kind, created_by, idempotency_key_digest, request_fingerprint)
                             VALUES (${APP}, ${PROJECT}, 'Service role', 'agent', ${SUBJECT}, ${'1'.repeat(64)}, ${'2'.repeat(64)})`);
        await db.execute(sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids,
                                 operations, held_by, created_at, expires_at, lineage_id, idempotency_key_digest, request_fingerprint)
                             VALUES (${KEY_ID}, ${PROJECT}, ${APP}, ${bearerSecretHash(KEY_BEARER)}, ${JSON.stringify(KEY_JWK)}::jsonb, ${KEY_THUMBPRINT},
                                     ${sql.param([SPACE])}::text[], ${sql.param(['ingest', 'search'])}::text[], ${SUBJECT}, ${SESSION_AT.toISOString()}::timestamptz,
                                     ${new Date(SESSION_AT.getTime() + 3_600_000).toISOString()}::timestamptz, ${KEY_ID}, ${'3'.repeat(64)}, ${'4'.repeat(64)})`);
        return undefined;
    });
    await run(STEP.write, async () => {
        // The subject's record whose participant the stores' reads find below, after the write it names: no writer of the product writes
        // one of no document, so the gate's own SQL writes it, as this file writes each row of its own, in SQL text, never through a table's symbol.
        await db.execute(reservedWrite(MEMORY_WRITE, SPACE, MEMORY_ID));
        await db.execute(sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns)
                             VALUES (${PROJECT}, ${SPACE}, ${MEMORY_ID}, 'subject', ${SUBJECT}, 'person', 'The gate wrote this.', ${MEMORY_WRITE})`);
        return undefined;
    });
    // core.all_match in a session no other step has called it in, beside a type of that session named text,
    // made before its first call; the control above first. This file names no type here but the catalog's,
    // by its schema: the control leaves pg_temp searched first, and the session's text would be this file's.
    await run(STEP.ownText, async () => {
        const own = session();
        try {
            await own.db.transaction(async (tx) => {
                await tx.execute(sql`CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (VALUE = 'shadow')`);
                await tx.execute(sql.raw(TWIN_REACHED));
                const [row] = await tx.execute<{ held: unknown }>(sql.raw(`SELECT core.all_match(${MATCHED}) AS held`));
                throw new RolledBack(row.held === true ? undefined : `answered ${String(row.held)}, where the list holds to the pattern`);
            });
        } catch (error) {
            if (error instanceof RolledBack) return error.wrong;
            throw error;
        } finally {
            await own.close();
        }
        return 'the transaction was not rolled back';
    });
    // The stores of the ingest by document, their rows written by this file's SQL in one transaction: the document's row first, as a stage
    // writes its rows (core.written_in_a_transition), each store read by its read, and the fact's participant last, which its record's
    // key refuses where the fact was never written. The Space's deletion below takes the document's rows, and the fact's the participant.
    await run(STEP.storeReads, async () => {
        await db.transaction(async (tx) => {
            // At its first stage, under the project's erasure mark, 0 before any erasure, in the row its project was made with. Its
            // fingerprint read back from the passage it writes, as the role reads it (core.source_fingerprint), which the commit holds
            // (core.fingerprint_holds).
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                     version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark)
                                 VALUES (${PROJECT}, ${SPACE}, ${DOCUMENT_ID}, 'subject', ${SUBJECT}, ${SOURCE_DOC}, 1, 1, 1, now(), 1, 'person', 'document',
                                         ${'5e'.repeat(32)}, '{1,1,0}')`);
            await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key)
                                 VALUES (${PROJECT}, ${DOCUMENT_ID}, 1, 1, 1, 'A table the gate wrote.', true, pg_catalog.md5(${PROJECT} || '/' || ${SPACE}))`);
            await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id)
                                 WHERE project_id = ${PROJECT} AND document_id = ${DOCUMENT_ID}`);
            await tx.execute(sql`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                                 VALUES (${PROJECT}, ${DOCUMENT_ID}, 1, 1, 1, 1, ${sql.param(['The gate', 'The role'])}::pg_catalog.text[])`);
            await tx.execute(sql`INSERT INTO core.written_as_one (project_id, document_id, version, long_form, short_form)
                                 VALUES (${PROJECT}, ${DOCUMENT_ID}, 1, ${LONG_FORM}, 'GR')`);
        });
        const documentIds = [DOCUMENT_ID];
        const once = (what: string, rows: readonly unknown[]) => (rows.length === 1 ? undefined : `${what}: found ${rows.length} row(s), where the store holds one`);
        const wrong = [
            once('the document', (await readDocuments(db, { reader, scope, documentIds })).rows),
            once('its passages', (await readPassages(db, { reader, scope, documentIds })).rows),
            once('its table\'s lines', (await readTableLines(db, { reader, scope, documentIds })).rows),
            once('its forms written as one', (await readWrittenAsOne(db, { reader, scope, forms: [LONG_FORM] })).rows),
        ];
        await db.execute(sql`INSERT INTO core.record_participants (project_id, cluster_id, memory_id, ordinal, participant, role)
                             VALUES (${PROJECT}, ${SPACE}, ${MEMORY_ID}, 1, ${PARTICIPANT}, 'party')`);
        return first(...wrong);
    });
    // The search over the store's passage: its words in its Space's partition and its vector, as a first stage writes them, then the
    // statement, finding it once, at the first place of each channel: its fused score is the two first places'.
    await run(STEP.passageSearch, async () => {
        const unit = `[${[1, ...new Array<number>(1535).fill(0)].join(',')}]`;
        await db.execute(sql`INSERT INTO core.passage_lexicon (space_key, project_id, cluster_id, document_id, ordinal, owner_kind, owner_id, space_publication, lexicon,
                                 embedding_model, embedding)
                             SELECT pg_catalog.md5(d.project_id || '/' || d.cluster_id), d.project_id, d.cluster_id, d.document_id, 1, d.owner_kind, d.owner_id,
                                    d.space_publication, 'A table the gate wrote.', ${EMBEDDING_SPACE_STAMP}, ${unit}::extensions.vector
                             FROM core.documents d WHERE d.project_id = ${PROJECT} AND d.document_id = ${DOCUMENT_ID}`);
        const search = { reader, scope, question: 'the gate table', vector: [1, ...new Array<number>(1535).fill(0)], embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0,
            day: dayAt(Date.now()) };
        const once = (what: string, rows: readonly unknown[]) => (rows.length === 1 ? undefined : `${what}: found ${rows.length} row(s), where the store holds one`);
        const found = await searchPassages(db, search);
        const fused = found[0]?.score;
        // As a model reads it: what of its records no longer holds read beside each row, none of a passage of no record.
        const told = await searchPassages(db, { ...search, forModel: true });
        const answering = await searchPassagesAnswering(db, search);
        const source = JSON.stringify(answering.source);
        return first(once('the statement', found),
            fused !== undefined && Math.abs(fused - 2 / (RRF_K + 1)) < 1e-12 ? undefined : `the passage fused to ${String(fused)}, where each channel finds it first`,
            once('the statement for a model', told), told[0]?.moved.length === 0 ? undefined : 'the passage of no record says a value of it no longer holds',
            once('the statement to be answered', answering.rows),
            source === JSON.stringify({ passages: [{ documentId: DOCUMENT_ID, ordinal: 1, text: 'A table the gate wrote.', namespace: null, entries: [], clear: true }], briefs: [], writes: [], sourceKeys: [] })
                ? undefined : `the answer's source is not the passage's: ${source}`);
    });
    // The same search in clear for the subject's key, which holds, whose own level and its app's it reads: the passage found once beside the
    // material its rendering reads, and its audit line written by the statement; and for an edge credential of each audience, a session and
    // a key no row holds, the levels read again by their rules, each withdrawn, its reason, and no audit line.
    await run(STEP.passageSearchInClear, async () => {
        const search = { reader, scope, question: 'the gate table', vector: [1, ...new Array<number>(1535).fill(0)], embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0,
            day: dayAt(Date.now()) };
        const at = SESSION_AT.getTime() + 1_000;
        const found = await searchPassagesInClear(db, search, { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'rows', clear: EXIT_FAMILIES, at, limit: 10 });
        const wrong: Array<string | undefined> = [found.rows.length === 1 ? undefined : `the key: found ${found.rows.length} row(s), where the store holds one`,
            found.material === null ? 'the key: no material beside the row' : undefined];
        const gone = [
            [{ kind: 'edge', credential: randomUUID(), audience: 'edge-rest', hostClient: null }, 'no_live_session'],
            [{ kind: 'edge', credential: randomUUID(), audience: 'edge-mcp', hostClient: 'service-role-host' }, 'no_live_session'],
            [{ kind: 'session', session: randomUUID() }, 'no_live_session'], [{ kind: 'key', key: `key_${'0'.repeat(24)}` }, 'no_live_key'],
        ] as const;
        for (const [recipient, reason] of gone) {
            const subject = recipient.kind === 'key' ? recipient.key : SUBJECT;
            const refused = await searchPassagesInClear(db, search, { subject, recipient, want: 'rows', clear: EXIT_FAMILIES, at, limit: 10 }).then(() => null, (error: unknown) => error);
            wrong.push(refused instanceof CredentialWithdrawn && refused.reason === reason ? undefined : `${recipient.kind}: ${String(refused)}, where its credential holds nowhere`);
        }
        const lines = await db.execute(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM core.audit_logs WHERE action = 'served_in_clear' AND project_id = ${PROJECT}`) as unknown as Array<{ n: number }>;
        // The same search by a key's read cone under its forbidden level, the form whose clear's predicate is a condition: another
        // namespace's private row read by none.
        const held = await searchPassagesInClear(db, { ...search, reader: coned }, { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'rows', clear: EXIT_FAMILIES, at, limit: 10 });
        return first(...wrong, lines[0]?.n === 1 ? undefined : `${String(lines[0]?.n)} audit line(s) served in clear, where the key's search wrote one`,
            held.rows.length === 0 && held.material.writings.length === 0 ? undefined : 'a read cone read a private row of another namespace');
    });
    // The reads the search's tools make (services/core/src/search/tools.ts), each with every filter and with none, on the rows the stores'
    // step wrote: the document's table line found with its first line, and no record of a type of the catalog, which no step wrote yet.
    // The memories are read after the documents, and the nearest records last, which name pgvector's types.
    await run(STEP.toolReads, async () => {
        const read = { reader, scope };
        const period = { from: '2026-01-01', to: '2026-12-31' };
        const documentIds = [DOCUMENT_ID];
        const lines = { documentIds, pages: [1], tables: [1], containsAll: ['gate'], containsAny: ['ROLE', 'nobody'], cells: [{ column: 'The gate', texts: ['gate'] }] };
        const all = (await readTableLines(db, read)).rows;
        const wrong = [
            (await readDocuments(db, { ...read, documentIds, take: { rows: 1 } })).rows.length === 1 ? undefined : 'the document is not the one the stores\' step wrote',
            none((await readPassages(db, { ...read, documentIds, pages: [1], ordinals: [1], tag: LONG_FORM })).rows),
            (await readPassages(db, { ...read, take: { rows: 1 } })).rows.length === 1 ? undefined : 'the passages of the scope are not the document\'s one',
            none((await readTableLines(db, { ...read, ...lines })).rows),
            none((await readTableLines(db, { ...read, containsAll: [PARTICIPANT, MAIL] })).rows),
            all.length === 1 && JSON.stringify(all[0]!.head) === JSON.stringify(['The gate', 'The role']) ? undefined : 'the table\'s line is not read beside its first',
            (await readCountedTableLines(db, read)).counts.matching === 1 ? undefined : 'the one line is not counted',
            none((await readTypes(db, { ...read, typeNames: ['gate_no_type'] })).rows),
            none((await readTypes(db, read)).rows),
        ];
        const filter = {
            typeName: 'person', documentIds, participant: PARTICIPANT, role: 'party', mentions: PARTICIPANT, fieldEquals: [{ field: 'role', value: 'party' }],
            fieldHolds: [{ field: 'role', text: 'part' }], eventIn: period, documentIn: period, roleIn: period, today: '2026-06-30',
        };
        // A traversal of every step, with its forms, its roles, its period and its records' standings, and one of a step and no filter: the fact
        // is of no type of the catalog.
        const traversal = { ...read, start: PARTICIPANT, depth: 4, forms: [LONG_FORM], roles: ['party'], at: period, today: '2026-06-30', cap: 60, participants: 12,
            standingsAt: '2026-06-30' };
        const zero = { matching: 0, unknownEvent: 0, unknownDocument: 0, unknownRole: 0, mentionedOnly: 0 };
        // The page and its counts the tools read in one statement, from a key and at one, and with what it reads beside each row.
        const counted = await readCountedRecords(db, { ...read, ...filter, take: { at: [SPACE, '5a'.repeat(16)], rows: 25 } });
        const beside = await readCountedRecords(db, { ...read, ...filter, participants: 12, rolesOf: PARTICIPANT, standingsAt: '2026-06-30', documents: true, take: { rows: 25 } });
        // A unit's history of the record the stores' step wrote, of no type: from its first page, after a place at the read's generation, and at
        // a place a cursor of another generation names, which the statement keeps where the project does.
        const history = { ...read, day: '2026-06-30', generation: 0, record: [SPACE, MEMORY_ID] as const, rows: 25 };
        const histories = [await readUnitHistory(db, history), await readUnitHistory(db, { ...history, after: ['2026-06-30', MEMORY_ID], cursorAt: 0 }),
            await readUnitHistory(db, { ...history, at: ['2026-06-30', MEMORY_ID], cursorAt: 7 }), await readUnitHistory(db, { ...history, saidIn: true })];
        const countedLines = await readCountedTableLines(db, { ...read, ...lines, saidIn: true, take: { after: [DOCUMENT_ID, 1, 1], rows: 60 } });
        const countedPassages = await readCountedPassages(db, { ...read, documentIds, pages: [1], take: { at: [DOCUMENT_ID, 1], rows: 1 } });
        // The page and the traversal as a model reads them, with what of each record no longer holds.
        const told = await readCountedRecords(db, { ...read, ...filter, standingsAt: '2026-06-30', moved: true, take: { rows: 25 } });
        const traversedForModel = await readTraversal(db, { ...traversal, moved: true, saidIn: true });
        const traversed = await readTraversal(db, traversal);
        const unfiltered = await readTraversal(db, { ...read, start: PARTICIPANT, depth: 1, cap: 60, participants: 12 });
        // From an identity of one tag, whose links are read by it alone.
        const ofMail = await readTraversal(db, { ...read, start: MAIL, depth: 1, cap: 60, participants: 12 });
        // Its counts as a list, whatever the order of the keys of the JSON they cross the wire in: each step's frontier and its cuts, then the rest.
        const countsOf = ({ levels, undated, reached, forms, places }: typeof traversed.counts) => JSON.stringify([levels.map((l) => [l.from, l.cut]), undated, reached,
            forms, places === null ? null : [places.passages, places.records]]);
        const nothingFrom = (from: readonly number[]) => JSON.stringify([from.map((n) => [n, null]), 0, 0, null, [0, 0]]);
        wrong.push(
            JSON.stringify((await readCountedRecords(db, { ...read, participant: PARTICIPANT })).counts) === JSON.stringify(zero) ? undefined : 'a record of the catalog counted, where no step wrote one',
            none(counted.rows),
            none(beside.rows),
            none(told.rows),
            none(traversedForModel.rows),
            JSON.stringify(counted.counts) === JSON.stringify(zero) ? undefined : 'a record of the catalog counted with its page, where no step wrote one',
            none(countedLines.rows),
            JSON.stringify(countedLines.counts) === JSON.stringify({ named: 1, matching: 0, tablesWithout: 0, otherShape: 0, headsWithout: null, anyLine: true })
                ? undefined : 'the counts read with the filtered lines are not those of the one line',
            countedPassages.rows.length === 1 && countedPassages.counts.matching === 1 ? undefined : 'the document\'s one passage is not read with its count',
            none(traversed.rows),
            countsOf(traversed.counts) === nothingFrom([1, 0, 0, 0]) ? undefined : `a traversal read with its counts counted a record: ${countsOf(traversed.counts)}`,
            (await readRoles(db, { ...read, typeName: 'person', participant: PARTICIPANT })).total === 0 && (await readRoles(db, { ...read, saidIn: true })).total === 0
                ? undefined : 'a role of a record of the catalog read, where no step wrote one',
            none((await readPassagePlaces(db, { ...read, tags: [LONG_FORM] })).rows),
            none((await readRecordPlaces(db, { ...read, tags: [PARTICIPANT] })).rows),
            none((await readNamePairs(db, { ...read, tag: PARTICIPANT })).rows),
            // An identity that is no name has one tag, asked as it is where no generation is published.
            none((await readNamePairs(db, { ...read, tag: MAIL })).rows),
            none((await readCountedRecords(db, { ...read, participant: MAIL })).rows),
            none(unfiltered.rows),
            ...[unfiltered, ofMail].map(({ counts }) => (countsOf(counts) === nothingFrom([1]) ? undefined : `a traversal of the graph counted a record: ${countsOf(counts)}`)),
            histories.every((h) => !h.found && h.total === 0 && h.statements.length === 0 && h.generation === 0) ? undefined
                : `a unit's history read of a record of no type: ${JSON.stringify(histories)}`,
            none(await searchRecords(db, { ...read, vector: PRIMARY, embeddingModel: EMBEDDING_SPACE_STAMP, day: dayAt(Date.now()), generation: 0 })),
            none(await searchRecords(db, { ...read, vector: PRIMARY, embeddingModel: EMBEDDING_SPACE_STAMP, day: dayAt(Date.now()), generation: 0, moved: true, leaves: ['ORGANIZATION'] })),
        );
        // The records tool's pages of units: a type read whole from its first unit, and as an answer reads it, with where what its rows say is written, a period asked or none; bounded by every filter, a value's tested on each front
        // with the period it holds in, after a unit, which counts none; bounded by a key's field alone, at a unit; by a key's field with the
        // period it holds in, of a word, its fronts read by their addresses, and of a name, whose walk weighs what its fronts read through their
        // tags; the type's units of the reader's own writes held in a period, no value asked; and a type that typed writes alone fill, whose page looks
        // for no document not read whole. No record is of the type: no unit, none counted.
        const units = { ...read, generation: 0, day: '2026-06-30', typeId: `typ_${'0a'.repeat(12)}`, keyFields: ['role'], rows: 25, walkMost: WALK_US_MOST };
        const whole = await readUnitPage(db, units);
        const followed = await readUnitPage(db, { ...units, saidIn: true });
        const followedIn = await readUnitPage(db, { ...units, saidIn: true, heldIn: period });
        const held = await readUnitPage(db, { ...units, ...filter, fieldHolds: [...filter.fieldHolds, { field: 'role', text: MAIL }], keyFields: ['name'], heldIn: period, after: '0'.repeat(32) });
        const keyed = await readUnitPage(db, { ...units, ...filter, fieldHolds: [], at: '0'.repeat(32) });
        const keyHeld = await readUnitPage(db, { ...units, ...filter, heldIn: period });
        const nameHeld = await readUnitPage(db, { ...units, ...filter, fieldEquals: [{ field: 'role', value: PARTICIPANT }], heldIn: period });
        const heldAlone = await readUnitPage(db, { ...units, heldIn: period, filters: { writers: [MINE] } });
        const typedAlone = await readUnitPage(db, { ...units, typedWritesOnly: true });
        wrong.push(
            none(whole.units), whole.counts.total === null && !whole.counts.anyOfType ? undefined : 'a type read whole counted a unit, or no total',
            none(followed.units), followed.counts.total === null && !followed.counts.anyOfType ? undefined : 'a type read whole with its ends counted a unit, or no total',
            none(followedIn.units), followedIn.counts.total === null ? undefined : `a type's units held in a period, with where each value is written, counted ${String(followedIn.counts.total)}`,
            none(held.units), held.counts.total === null ? undefined : `a bounded page of what holds counted ${String(held.counts.total)}`,
            none(keyHeld.units), keyHeld.counts.total === null ? undefined : `a key's field's page of what holds counted ${String(keyHeld.counts.total)}`,
            none(nameHeld.units), nameHeld.counts.total === null ? undefined : `a name's key field's page of what holds counted ${String(nameHeld.counts.total)}`,
            none(heldAlone.units), heldAlone.counts.total === null ? undefined : `a type's units held in a period counted ${String(heldAlone.counts.total)}`,
            none(keyed.units), keyed.counts.total === 0 ? undefined : `a page bounded by a key's field counted ${String(keyed.counts.total)}`,
            none(typedAlone.units), typedAlone.counts.total === null && typedAlone.notWhole === null ? undefined
                : `a page of a type that typed writes alone fill counted ${String(typedAlone.counts.total)}, or a document not read whole`,
        );
        return first(...wrong);
    });
    // An agent's reads on the same rows (storeReads.ts): its first context and its search's source, the JSON each answers pinned.
    await run(STEP.agentReads, async () => {
        const read = { reader, scope };
        // Both of its forms: a reader who may list the catalog, its versions read; one who may not, none read.
        const context = await readAgentContext(db, { ...read, space: SPACE, lists: true });
        const unlisted = await readAgentContext(db, { ...read, space: SPACE, lists: false });
        const source = await readSearchSource(db, {
            ...read, passages: [{ documentId: DOCUMENT_ID, ordinal: 1 }], lines: [{ documentId: DOCUMENT_ID, tableNo: 1, lineNo: 1 }], briefs: [DOCUMENT_ID],
            records: [{ clusterId: SPACE, memoryId: MEMORY_ID }],
        });
        // A document of no day of issue: its receipt's day, which the row computes, said as a receipt's.
        const [{ day }] = await db.execute(sql`SELECT pg_catalog.to_char(stated_day, 'YYYY-MM-DD') AS day FROM core.documents WHERE document_id = ${DOCUMENT_ID}`) as unknown as [{ day: string }];
        const listed = { projectId: PROJECT, clusterId: SPACE, documentId: DOCUMENT_ID, ownerKind: 'subject', ownerId: SUBJECT, spacePublication: null, speaker: 'person',
            title: null, kind: null, documentPeriod: null, documentPeriodLabel: null, stated: null, received: day, lastPage: 1, version: 1, briefNs: null, mine: true };
        return first(
            [context, unlisted].every((c) => JSON.stringify(c) === JSON.stringify({
                documents: [listed], documentsTotal: 1, lines: 1, types: [], versions: [], versionsTotal: 0, sealing: { currentEpoch: 0, epochKeys: [] }, catalog: [],
            })) ? undefined : `the first context is not the document's one: ${JSON.stringify([context, unlisted])}`,
            JSON.stringify(source) === JSON.stringify({
                passages: [{ documentId: DOCUMENT_ID, ordinal: 1, page: 1, text: 'A table the gate wrote.', namespace: null, entries: [], clear: true }],
                lines: [{ documentId: DOCUMENT_ID, tableNo: 1, lineNo: 1, ordinal: 1 }], briefs: [], records: [],
            }) ? undefined : `the search's source is not the document's passage alone: ${JSON.stringify(source)}`,
        );
    });
    // What an answer in clear reads after its model (storeReads.ts, readAnswerMaterial), on the stores' rows: the passage shown and rested
    // on, its table's line, the record and the document rested on, each found once under the rule; a namespace no row names read for nothing;
    // one audit line.
    await run(STEP.answerInClear, async () => {
        const read = await readAnswerMaterial(db, { reader, scope }, {
            shown: [{ documentId: DOCUMENT_ID, ordinal: 1 }], restsOn: [{ documentId: DOCUMENT_ID, ordinal: 1 }, { documentId: DOCUMENT_ID, table: 1, line: 1 }, { spaceId: SPACE, recordId: MEMORY_ID },
                { documentId: DOCUMENT_ID }],
            namespaces: ['0123456789abcdef'], results: [{ handle: '[RESULT_0123456789abcdef_1]', writes: ['0123456789abcdef'], documents: [[DOCUMENT_ID, 1]] }], cards: ['[CARD_*1111]'],
            identities: [], written: ['0123456789abcdef'], documents: [[DOCUMENT_ID, null]], versions: [[DOCUMENT_ID, 1]],
        }, { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'answer', clear: EXIT_FAMILIES, at: SESSION_AT.getTime() + 1_000 });
        const lines = await db.execute(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM core.audit_logs WHERE action = 'served_in_clear' AND target_doc_path = ${`key:${KEY_ID}:answer`}`) as unknown as Array<{ n: number }>;
        // The same read by a key's read cone under its forbidden level, the form whose every arm takes the clear's predicate: another
        // namespace's private row read by none; a release of an organization's name, its family released by the project's switches.
        await db.execute(sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${PROJECT}, 'ORGANIZATION', 'on_request', 'on_request')
            ON CONFLICT (project_id, family) DO UPDATE SET release_policy = 'on_request'`);
        const [project] = await db.execute(sql`SELECT incarnation_id::pg_catalog.text AS incarnation FROM core.projects WHERE project_id = ${PROJECT}`) as unknown as Array<{ incarnation: string }>;
        const held = await readAnswerMaterial(db, { reader: coned, scope }, {
            shown: [{ documentId: DOCUMENT_ID, ordinal: 1 }], restsOn: [{ documentId: DOCUMENT_ID, ordinal: 1 }], namespaces: [], results: [], cards: ['[CARD_*1111]'],
            identities: [], written: [], documents: [], versions: [[DOCUMENT_ID, 1]],
        }, { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'reason', clear: EXIT_FAMILIES, at: SESSION_AT.getTime() + 1_000,
            release: { tags: ['[ORGANIZATION_0123456789abcdef]'], destination: 'test-destination', retentionDays: 400, incarnation: project!.incarnation, generation: 0 } });
        // The release's line, its own beside the request's: its tags and destination, kept exactly its destination's days and an access request's time.
        const released = await db.execute(sql`SELECT tags, destination, expires_at = occurred_at + interval '400 days' + interval '3 months' AS kept
            FROM core.release_audits WHERE project_ref = ${PROJECT} AND released_to = ${`key:${KEY_ID}:reason`}`) as unknown as Array<{ tags: string[]; destination: string; kept: boolean }>;
        await db.execute(sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`);
        return first(
            released.length === 1 && JSON.stringify([released[0]!.tags, released[0]!.destination, released[0]!.kept]) === JSON.stringify([['[ORGANIZATION_0123456789abcdef]'], 'test-destination', true])
                && held.releaseLine !== null ? undefined : `the release's line: ${JSON.stringify(released)}`,
            held.passages.size === 0 && held.material.writings.length === 0 && held.cards.length === 0 ? undefined : 'a read cone read a private row of another namespace',
            read.passages.size === 1 ? undefined : `${read.passages.size} passage(s), where the store holds one`,
            read.lines.size === 1 ? undefined : `${read.lines.size} line(s), where the store holds one`,
            read.records.size === 1 ? undefined : `${read.records.size} record(s), where the store holds one`,
            read.briefs.size === 1 ? undefined : `${read.briefs.size} document(s) rested on by address, where the store holds one`,
            read.documents.size === 1 ? undefined : `${read.documents.size} document(s), where the store holds one`,
            read.material.writings.every((w) => w.namespace !== '0123456789abcdef') ? undefined : 'a namespace no row names, read',
            lines[0]?.n === 1 ? undefined : `${String(lines[0]?.n)} audit line(s), where the answer wrote one`,
        );
    });
    // The computation's reads (services/core/src/answer/private.ts), on a document of their own, a stage's rows written in its transition:
    // its table's line taken as a row with every key and with none, a column no table names counted; the write its page names, under
    // the read rule, with its dictionary and its epoch's wrap, and none for a namespace no row names. Its rows deleted after, whatever came.
    await run(STEP.computeReads, async () => {
        const read = { reader, scope };
        await db.transaction(async (tx) => {
            await tx.execute(sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                                 VALUES (${PROJECT}, ${COMPUTE_NS}, 'family', ${SPACE}, ${MEMORY_ID}, 'gate')`);
            await tx.execute(sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
                                 VALUES (${PROJECT}, ${COMPUTE_NS}, 1, 1, ${SPACE}, ${MEMORY_ID}, ${COMPUTE_PIECE})`);
            await tx.execute(sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
                                 VALUES (${PROJECT}, 4, ${SPACE}, ${SPACE}, 0, ${COMPUTE_KID}, ${COMPUTE_WRAP})`);
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                     version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark)
                                 VALUES (${PROJECT}, ${SPACE}, ${COMPUTE_DOCUMENT}, 'subject', ${SUBJECT}, ${COMPUTE_SOURCE}, 1, 1, 1, now(), 1, 'person', 'document',
                                         ${'5a'.repeat(32)}, '{1,1,0}')`);
            await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key, tier3_ns)
                                 VALUES (${PROJECT}, ${COMPUTE_DOCUMENT}, 1, 1, 1, ${`Lot | Value\nLot 1 | ${COMPUTE_AMOUNT}`}, true,
                                         pg_catalog.md5(${PROJECT} || '/' || ${SPACE}), ${COMPUTE_NS})`);
            await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id)
                                 WHERE project_id = ${PROJECT} AND document_id = ${COMPUTE_DOCUMENT}`);
            await tx.execute(sql`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                                 VALUES (${PROJECT}, ${COMPUTE_DOCUMENT}, 1, 1, 1, 1, ${sql.param(['Lot', 'Value'])}::pg_catalog.text[]),
                                        (${PROJECT}, ${COMPUTE_DOCUMENT}, 1, 2, 1, 1, ${sql.param(['Lot 1', COMPUTE_AMOUNT])}::pg_catalog.text[])`);
        });
        try {
            const line = (value: string | null, unit: string | null, labels: readonly string[], write: string | null) => ({
                projectId: PROJECT, clusterId: SPACE, documentId: COMPUTE_DOCUMENT, ownerKind: 'subject', ownerId: SUBJECT, spacePublication: null, speaker: 'person', version: 1,
                tableNo: 1, lineNo: 2, page: 1, ordinal: 1, value, unit, labels, write, mine: true,
            });
            const counts = (taken: number, tablesWithout: number, headsWithout: unknown) => ({
                taken, repeated: 0, later: 0, tablesWithout, otherShape: 0, headsWithout, statedTwice: null, unitsStatedTwice: 0, labelledTwice: null, unitsLabelledTwice: 0,
                matched: taken === 0 ? null : [[COMPUTE_DOCUMENT, 1]], beside: null,
            });
            const every = await readLinesAsRows(db, {
                ...read, day: '2026-11-19', documentIds: [COMPUTE_DOCUMENT], pages: [1], tables: [1], containsAll: ['lot'], containsAny: ['LOT', 'nobody'],
                cells: [{ column: 'Lot', texts: ['lot 1'] }], value: { names: ['value'] }, labels: [{ names: ['lot'] }, { position: -1 }], unit: { position: 1 },
                lines: [2], from: 1, to: 2, skip: [3], saidIn: true,
            });
            const bare = await readLinesAsRows(db, { ...read, day: '2026-11-19' });
            const nameless = await readLinesAsRows(db, { ...read, day: '2026-11-19', value: { names: ['gate_no_column'] } });
            const named = await readNamedWrites(db, { ...read, namespaces: [COMPUTE_NS, '5b'.repeat(8)] });
            // A plan asked in clear: the same writes, the levels read again and its audit line, released to the subject's key.
            const released = await readNamedWrites(db, { ...read, namespaces: [COMPUTE_NS] }, {
                read: { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'private', clear: EXIT_FAMILIES, at: SESSION_AT.getTime() + 1_000 }, results: [[COMPUTE_NS]],
            });
            const planLines = await db.execute(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM core.audit_logs WHERE action = 'served_in_clear'
                AND target_doc_path = ${`key:${KEY_ID}:private`} AND after_state = 'rows 0 writings 1 results 1'`) as unknown as Array<{ n: number }>;
            // A plan in clear by a key's read cone under its forbidden level, the form that counts the clear's writes alone and names the
            // others held back.
            await readNamedWrites(db, { reader: coned, scope, namespaces: [COMPUTE_NS] }, {
                read: { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'private', clear: EXIT_FAMILIES, at: SESSION_AT.getTime() + 1_000 }, results: [[COMPUTE_NS]],
            });
            return first(
                JSON.stringify(released.writes) === JSON.stringify(named.writes) && typeof released.release?.released === 'string'
                    ? undefined : `the writes a plan in clear reads, and its release ${JSON.stringify(released)}`,
                planLines[0]?.n === 1 ? undefined : `${String(planLines[0]?.n)} audit line(s) of the plan in clear, where its statement wrote one`,
                JSON.stringify(every) === JSON.stringify({ rows: [line(COMPUTE_AMOUNT, COMPUTE_AMOUNT, ['Lot 1', COMPUTE_AMOUNT], COMPUTE_NS)], counts: counts(1, 0, null) })
                    ? undefined : `the line taken with every key read ${JSON.stringify(every)}`,
                JSON.stringify(bare) === JSON.stringify({ rows: [line(null, null, ['Lot 1'], null)], counts: counts(1, 0, null) })
                    ? undefined : `the lines taken with no key read ${JSON.stringify(bare)}`,
                JSON.stringify(nameless) === JSON.stringify({ rows: [], counts: counts(0, 1, [{ head: ['Lot', 'Value'] }]) })
                    ? undefined : `a column no table names read ${JSON.stringify(nameless)}`,
                JSON.stringify(named) === JSON.stringify({
                    writes: [{ memoryId: MEMORY_ID, namespace: COMPUTE_NS, space: SPACE, dictionary: [COMPUTE_PIECE.toString('base64url')] }],
                    sourceKeys: [{ purpose: 4, space: SPACE, counter: 0, kid: COMPUTE_KID, blob: COMPUTE_WRAP.toString('base64url') }],
                }) ? undefined : `the writes the rows name read ${JSON.stringify(named)}`,
            );
        } finally {
            await db.execute(sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${COMPUTE_DOCUMENT}`);
            await db.execute(sql`DELETE FROM core.tier3_namespaces WHERE project_id = ${PROJECT} AND ns = ${COMPUTE_NS}`);
            await db.execute(sql`DELETE FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND key_id = ${COMPUTE_KID}`);
        }
    });
    // The erasure of those stores: a document of the subject that names a person and another, its passage a table with a line, a form the
    // person is written as, a record the two share; the person erased, then one left in clear, whom a passage, the name of the record's type
    // and the description of one the document created name, erased by her key, then the document -- each form of the erasure's searches. The
    // rows are written in one transaction, the record last, so that without INSERT on the memories none is written and the erasure is
    // never called: the census names its functions then.
    await run(STEP.storeErasure, async () => {
        // A record of a document names a type of the catalog.
        await db.execute(sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
                             VALUES (${PROJECT}, ${IN_CLEAR_TYPE}, 1, 'declared', ${`The minutes ${IN_CLEAR} kept.`},
                                     ${JSON.stringify([{ name: 'name', type: 'string', description: 'The meeting.', required: false },
                                         { name: IN_CLEAR_FIELD, type: 'string', description: 'What she holds.', required: false }])}::jsonb, '[]'::jsonb, 'each', '[]'::jsonb)`);
        await db.execute(sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject,
                                 created_by_kind, created_by, created_by_document, created_by_class)
                             VALUES (${PROJECT}, ${CREATED_TYPE}, 1, 'auto', ${`A visit ${IN_CLEAR} made.`},
                                     ${JSON.stringify([{ name: 'site', type: 'string', description: 'The site.', required: false }])}::jsonb, '[]'::jsonb, 'each', '[]'::jsonb,
                                     'subject', ${SUBJECT}, ${ERASED_DOCUMENT}, 'person')`);
        await db.transaction(async (tx) => {
            // The brief's derived write, which the brief names (documents_brief_ns_fk), masked from the page's write by its generating call.
            await tx.execute(sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by, sources, generating_call)
                                 VALUES (${PROJECT}, ${BRIEF_NS}, 'family', ${SPACE}, ${SHARED_MEMORY_ID}, 'masker-service-role',
                                         ${sql.param([PAGE_NS])}::pg_catalog.text[], 'brief:service-role')`);
            // At its third stage, under the project's mark, which a record of the document names (memories_source_fk), with what that stage
            // wrote of its table's line and left of its records.
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                     version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark, records_mark, coverage, records_residue,
                                     brief_residue, brief, brief_ns, tags)
                                 VALUES (${PROJECT}, ${SPACE}, ${ERASED_DOCUMENT}, 'subject', ${SUBJECT}, ${ERASED_SOURCE}, 1, 1, 3, now(), 1, 'person', 'document',
                                         ${'5c'.repeat(32)}, '{1,3,0}', 0,
                                         ${JSON.stringify({ 1: { lines: 1, numbered: 1, recorded: 1 } })}::jsonb, ${JSON.stringify(RESIDUE)}::jsonb, ${JSON.stringify(BRIEF_RESIDUE)}::jsonb,
                                         ${JSON.stringify({ title: `The minutes of ${ERASED} and ${STAYS}` })}::jsonb, ${BRIEF_NS},
                                         ${sql.param([ERASED, STAYS])}::pg_catalog.text[])`);
            await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, space_key)
                                 VALUES (${PROJECT}, ${ERASED_DOCUMENT}, 1, 1, 1, ${`${ERASED} | ${STAYS}`}, true, ${sql.param([ERASED, STAYS])}::pg_catalog.text[],
                                         pg_catalog.md5(${PROJECT} || '/' || ${SPACE}))`);
            // The page's other passage, which holds a person's name in clear: the page's unit read over both once it is rewritten.
            await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, erasure_keys, space_key)
                                 VALUES (${PROJECT}, ${ERASED_DOCUMENT}, 1, 2, 1, ${`${IN_CLEAR} kept them.`}, false, ${sql.param([IN_CLEAR_KEY])}::pg_catalog.text[],
                                         pg_catalog.md5(${PROJECT} || '/' || ${SPACE}))`);
            await tx.execute(sql`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                                 VALUES (${PROJECT}, ${ERASED_DOCUMENT}, 1, 1, 1, 1, ${sql.param([ERASED, STAYS])}::pg_catalog.text[])`);
            await tx.execute(sql`INSERT INTO core.written_as_one (project_id, document_id, version, long_form, short_form)
                                 VALUES (${PROJECT}, ${ERASED_DOCUMENT}, 1, ${ERASED}, 'ER')`);
            await tx.execute(reservedWrite(SHARED_WRITE, SPACE, SHARED_MEMORY_ID));
            await tx.execute(sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, type_version, document_id,
                                     document_version, source_fingerprint, passage_ordinal, erasure_mark, evidence, tags, content, extracted_fields, tier3_ns)
                                 VALUES (${PROJECT}, ${SPACE}, ${SHARED_MEMORY_ID}, 'subject', ${SUBJECT}, ${IN_CLEAR_TYPE}, 1, ${ERASED_DOCUMENT}, 1, ${'5c'.repeat(32)},
                                         1, 0, ${`${ERASED} and ${STAYS}`}, ${sql.param([ERASED, STAYS, AS_A_PLACE])}::pg_catalog.text[], ${`${ERASED} kept the minutes with ${STAYS} at ${AS_A_PLACE}.`},
                                         ${JSON.stringify({ [IN_CLEAR_FIELD]: 'a half' })}::jsonb, ${SHARED_WRITE})`);
            // Its vector, in its Space's partition: the erasure clears it with the statement it rewrites, and again where the field it
            // names follows a name renamed.
            await tx.execute(sql`INSERT INTO core.record_vectors (space_key, project_id, cluster_id, memory_id, embedding_model, embedding)
                                 VALUES (pg_catalog.md5(${PROJECT} || '/' || ${SPACE}), ${PROJECT}, ${SPACE}, ${SHARED_MEMORY_ID}, ${EMBEDDING_SPACE_STAMP},
                                         ${`[${PRIMARY.join(',')}]`})`);
            await tx.execute(sql`INSERT INTO core.record_participants (project_id, cluster_id, memory_id, ordinal, participant, role)
                                 VALUES (${PROJECT}, ${SPACE}, ${SHARED_MEMORY_ID}, 1, ${ERASED}, 'chair'),
                                        (${PROJECT}, ${SPACE}, ${SHARED_MEMORY_ID}, 2, ${STAYS}, ${`secretary of ${ERASED}`})`);
            await tx.execute(sql`INSERT INTO core.conversations (project_id, cluster_id, conversation_id, actor_kind, actor_id, owner_kind, owner_id, creation_key_digest,
                                     creation_fingerprint, private, off_record, last_position)
                                 VALUES (${PROJECT}, ${SPACE}, ${ERASED_CONVERSATION}, 'subject', ${SUBJECT}, 'subject', ${SUBJECT}, ${'5d'.repeat(32)}, ${'5e'.repeat(32)}, false, false, 3)`);
            await tx.execute(sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                                 VALUES (${PROJECT}, ${TURN_NS}, 'message', ${SPACE}, ${'1d'.repeat(16)}, 'gate')`);
            await tx.execute(sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, text, tags, answer)
                                 VALUES (${PROJECT}, ${SPACE}, ${ERASED_CONVERSATION}, 1, 'answer', ${'8d'.repeat(16)}, ${`${ERASED} kept the minutes.`},
                                         ${sql.param([ERASED])}::pg_catalog.text[], ${JSON.stringify({ member: { text: `${ERASED} kept the minutes.` } })}::jsonb)`);
            await tx.execute(sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, speaker, actor_kind, actor_id,
                                     idempotency_key_digest, request_fingerprint, shown, text, tags, tier3_ns, value_subjects)
                                 VALUES (${PROJECT}, ${SPACE}, ${ERASED_CONVERSATION}, 2, 'turn', ${'1d'.repeat(16)}, 'person', 'subject', ${SUBJECT}, ${'5f'.repeat(32)},
                                         ${'5c'.repeat(32)}, '[]'::jsonb, ${`${ERASED} owes ${HER_VALUE}.`}, ${sql.param([ERASED])}::pg_catalog.text[], ${TURN_NS},
                                         ${JSON.stringify({ [HER_VALUE]: [ERASED] })}::jsonb)`);
            await tx.execute(sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, text, answer)
                                 VALUES (${PROJECT}, ${SPACE}, ${ERASED_CONVERSATION}, 3, 'answer', ${'8e'.repeat(16)}, ${`The debt is ${HER_VALUE}.`},
                                         ${JSON.stringify({ member: { text: `The debt is ${HER_VALUE}.` } })}::jsonb)`);
            await tx.execute(reservedWrite(COPY_NS, SPACE, COPY_MEMORY_ID));
            await tx.execute(sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by, sources, generating_call)
                                 VALUES (${PROJECT}, ${COPY_BRIEF_NS}, 'family', ${SPACE}, ${COPY_MEMORY_ID}, 'masker-service-role',
                                         ${sql.param([COPY_NS])}::pg_catalog.text[], 'brief:service-role')`);
            // A memory that replaces the document erased first, so that its erasure clears what names that document, as the role (storeErasure.ts, bindingsTaken).
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                     version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark, records_mark, coverage, records_residue,
                                     brief_residue, brief, brief_ns, replaces_document, replaces_version, replaces_because)
                                 VALUES (${PROJECT}, ${SPACE}, ${COPY_DOCUMENT}, 'subject', ${SUBJECT}, ${`mem_${COPY_MEMORY_ID}`}, 1, 1, 3, now(), 1, 'person', 'said',
                                         ${'3a'.repeat(32)}, '{1,3,0}', 0, ${JSON.stringify({ 1: { lines: 1, numbered: 1, recorded: 1 } })}::jsonb, ${JSON.stringify(RESIDUE)}::jsonb, ${JSON.stringify(BRIEF_RESIDUE)}::jsonb,
                                         ${JSON.stringify({ title: 'A fact' })}::jsonb, ${COPY_BRIEF_NS}, ${ERASED_DOCUMENT}, 1, 'changed')`);
            await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tier3_ns, copied_from, copied_as, space_key)
                                 VALUES (${PROJECT}, ${COPY_DOCUMENT}, 1, 1, 1, ${COPIES.map(([, copy]) => copy).join(' | ')}, true, ${COPY_NS},
                                         ${sql.param(COPIES.map(([value]) => value))}::pg_catalog.text[], ${sql.param(COPIES.map(([, copy]) => copy))}::pg_catalog.text[],
                                         pg_catalog.md5(${PROJECT} || '/' || ${SPACE}))`);
            await tx.execute(sql`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                                 VALUES (${PROJECT}, ${COPY_DOCUMENT}, 1, 1, 1, 1, ${sql.param(COPIES.map(([, copy]) => copy))}::pg_catalog.text[])`);
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                     version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark, typed_records)
                                 VALUES (${PROJECT}, ${SPACE}, ${IN_FLIGHT_DOCUMENT}, 'subject', ${SUBJECT}, ${`mem_${'3b'.repeat(16)}`}, 1, 1, 1, now(), 1, 'person', 'said',
                                         ${'3b'.repeat(32)}, '{1,1,0}',
                                         ${JSON.stringify({ type: { id: `typ_${'3b'.repeat(12)}`, version: 1 }, records: [{ fields: { who: ERASED, due: SHARED_VALUE }, passage: 1 },
                                             { fields: { who: OTHER_PERSON, due: SHARED_VALUE }, passage: 2 }] })}::jsonb)`);
            await tx.execute(reservedWrite(IN_FLIGHT_NS, SPACE, `8${'3c'.repeat(15)}c`));
            for (const [ordinal, who] of [[1, ERASED], [2, OTHER_PERSON]] as const) {
                await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, tier3_ns, space_key)
                                     VALUES (${PROJECT}, ${IN_FLIGHT_DOCUMENT}, 1, ${ordinal}, 1, ${`survey ${ordinal}\nwho: ${who}\ndue: ${SHARED_VALUE}\n`}, false,
                                             ${sql.param([who])}::pg_catalog.text[], ${IN_FLIGHT_NS}, pg_catalog.md5(${PROJECT} || '/' || ${SPACE}))`);
            }
            await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id)
                                 WHERE project_id = ${PROJECT} AND document_id = ${IN_FLIGHT_DOCUMENT}`);
        });
        // The masker's side, as the masker answers it: her name in clear written [REDACTED], in a text and in a name of the catalog.
        const masker = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({
            text: text.replaceAll(IN_CLEAR, REDACTED).replaceAll(IN_CLEAR.toLowerCase().replace(' ', '_'), REDACTED), pieceKeys: [], entries: [],
        }));
        // The masker's reseal as the run's double: an amount given again under its counter past a hundred, its write holding no dictionary of the gate's.
        const byTag = await erasePersonRows(db, { projectId: PROJECT, tags: [ERASED], erasureKeys: [], pieceKeys: [] }, masker, undefined, {
            keep: async (tx, done, changes) => { await askUpkeep(tx, erasureUpkeep(PROJECT, done), changes); },
            giveAgain: async (_tx, _ns, tags) => tags.map((tag) => tag.replace(/_([0-9]+)\]$/u, (_all, n: string) => `_${Number(n) + 100}]`)),
        });
        // Keeping nothing, as an erasure no runner holds may: its change rows' rewrite a statement of its own.
        const byKey = await erasePersonRows(db, { projectId: PROJECT, tags: [], erasureKeys: [IN_CLEAR_KEY], pieceKeys: [] }, masker);
        // Every text left read for a name no key says (erasureReading.ts), a row a lot, each store to its end, the masker finding one in each; and what it found taken.
        const inEach = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text: text.replace(/[a-z]+/u, REDACTED), pieceKeys: [], entries: [] }));
        const unread = { projectId: PROJECT, tags: [], erasureKeys: [IN_CLEAR_KEY], pieceKeys: [] };
        // The project's names an administrator's text it finds is read beside, read in their lots, the masker reading none of them in it.
        const others: OthersBeside = async (texts) => { await othersAmong(db, unread, async () => {}); return inEach(texts); };
        let [reading, found] = [readingOf(EVERY_ROW), NOTHING_FOUND];
        while (!readingEnded(reading)) ({ reading, found } = await readLot(db, unread, reading, found, 1, inEach, others));
        const byText = await erasePersonRows(db, unread, masker, undefined, { unkeyed: { found, others } });
        await readLot(db, unread, { since: { mark: byText.mark!, at: byText.markedAt }, store: 3, after: [] }, NOTHING_FOUND, 1, inEach, others);
        // The texts an administrator wrote that it found, and a key's named since, her short name in two: one rewritten within its most, one past it,
        // written [REDACTED] whole.
        await db.execute(sql`UPDATE core.projects SET project_name = ${`${'x'.repeat(NAME_MAX - 3)} Il`} WHERE project_id = ${PROJECT}`);
        await db.execute(sql`UPDATE core.api_keys SET name = 'Il' WHERE key_id = ${KEY_ID}`);
        const short = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text: text.replaceAll('Il', REDACTED), pieceKeys: [], entries: [] }));
        const byName = await erasePersonRows(db, unread, short, undefined, { unkeyed: { found: { ...NOTHING_FOUND, administered: [...found.administered, ['api_keys', KEY_ID]] },
            others: async (texts) => { await othersAmong(db, unread, async () => {}); return short(texts); } } });
        const named = await db.execute<{ text: string }>(sql`SELECT p.project_name AS text FROM core.projects p WHERE p.project_id = ${PROJECT}
                                                              UNION ALL SELECT k.name FROM core.api_keys k WHERE k.key_id = ${KEY_ID}`);
        // A project that is not there: its mark moves no row, its project is read for none, and nothing of it is found.
        const absent = await erasePerson(db, { projectId: `${PROJECT}-absent`, tags: [ERASED], erasureKeys: [], pieceKeys: [] }, masker);
        const { erased } = await eraseDocument(db, { projectId: PROJECT, documentId: ERASED_DOCUMENT });
        const [copied] = await db.execute<{ text: string; replaces: string | null }>(sql`SELECT p.text, d.replaces_document AS replaces FROM core.passages p
                                                                                        JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id
                                                                                        WHERE p.project_id = ${PROJECT} AND p.document_id = ${COPY_DOCUMENT}`);
        const copy = await eraseDocument(db, { projectId: PROJECT, documentId: COPY_DOCUMENT });
        const [{ kept }] = await db.execute<{ kept: number }>(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS kept FROM core.record_types t
                                                                  WHERE t.project_id = ${PROJECT} AND t.type_name = ${CREATED_TYPE}`);
        await db.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
                             VALUES (${PROJECT}, ${SPACE}, ${PLAIN_DOCUMENT}, 'subject', ${SUBJECT}, ${`pdf_${'7b'.repeat(8)}`}, 1)`);
        const plain = await eraseDocument(db, { projectId: PROJECT, documentId: PLAIN_DOCUMENT });
        const counted = JSON.stringify([byTag.mark, byTag.deleted, byTag.rewritten, byTag.attempts, copied?.text, byKey.mark, byKey.rewritten.passages,
            byKey.rewritten.types, byKey.renamed, [found.documents.length, found.messages.length, found.pages.length, found.administered.length], byText.mark,
            byName.rewritten.administered, named.map((row) => row.text), absent.mark]);
        return erased && copied?.replaces === null && copy.erased && kept === 0 && plain.erased && counted === JSON.stringify([1, { records: 1, participants: 1, forms: 1 },
            { documents: 2, passages: 3, tableLines: 2, records: 1, participants: 1, types: 0, messages: 3, administered: 0 }, 2, `${REDACTED} | ${COPIES[1][1]} | ${COPIES[2][1]}`, 2, 1, 2,
            { types: ['redacted_1'], fields: 1 }, [4, 3, 0, 3], 3, 2, [REDACTED, REDACTED], null])
            ? undefined : `the erasure did ${counted}, the document's ${erased ? 'was' : 'was not'} there, the memory replacing it named ${copied?.replaces}, and ${kept} of the type it created kept`;
    });
    /** What a read of the subject's write facts must find: the subject owns the project, administers it, and is a member of the Space. */
    const allFacts = (facts: SpaceWriteFacts) => (
        facts.project?.subjectIsOwner === true && facts.project.subjectIsAdministrator && facts.cluster !== null && facts.subjectIsClusterMember
            ? undefined : `read ${JSON.stringify(facts)}, where the subject owns and administers the project and is a member of the Space`);
    // A stage's commit reads them in its transaction, under its locks (services/core/src/repositories/documentStages.ts, gate).
    await run(STEP.lockedWriteFacts, async () => allFacts(await db.transaction((tx) => readSpaceWriteFacts(tx, space, SUBJECT, true))));
    const sessions = new PostgresSessionStore(db);
    const proof = { tokenHash: bearerSecretHash(BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: null };
    let sessionId = '';
    await run(STEP.sessionMint, async () => {
        const order = await sessions.logoutOrder();
        const minted = await sessions.forSubject(SUBJECT, 'mint', async (tx) => (await tx.standing(order) !== 'free'
            ? null
            : tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: proof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) })));
        sessionId = minted ?? '';
        return /^[0-9a-f-]{36}$/.test(sessionId) ? undefined : `the store returned ${JSON.stringify(minted)} as the session's id`;
    });
    await run(STEP.sessionRead, async () => {
        const session = await sessions.resolve(proof);
        return typeof session !== 'string' && session.sessionId === sessionId && session.subject === SUBJECT ? undefined : `read ${JSON.stringify(session)}, where the session is ${sessionId}`;
    });
    await run(STEP.sessionUnderKey, async () => {
        const under = { ...proof, thumbprint: KEY_THUMBPRINT };
        const underAnother = { ...proof, thumbprint: NEXT_KEY.thumbprint };
        const bound = await sessions.resolve(under);
        const another = await sessions.resolve(underAnother);
        const written = await sessions.revoke(underAnother);
        const still = await sessions.resolve(under);
        return first(
            typeof bound !== 'string' && bound.sessionId === sessionId && bound.key?.profile === 'bound' && bound.key.clientKeyThumbprint === KEY_THUMBPRINT
                ? undefined : `read ${JSON.stringify(bound)} under the client's key, where the session is ${sessionId}, bound to it`,
            another === 'client_proof_invalid' ? undefined : `read ${JSON.stringify(another)} under another key, where the session is bound to another`,
            !written.revoked && written.anotherKey ? undefined : `a logout with another key answered ${JSON.stringify(written)}, where it writes nothing and says why`,
            typeof still !== 'string' ? undefined : 'a logout with another key revoked the session',
        );
    });
    await run(STEP.sessionRotate, async () => {
        const until = proof.at + 65_000;
        const stolen = await sessions.rotateKey({ ...proof, thumbprint: NEXT_KEY.thumbprint }, NEXT_KEY, until);
        const moved = await sessions.rotateKey({ ...proof, thumbprint: KEY_THUMBPRINT }, NEXT_KEY, until);
        const read = await sessions.resolve(proof);
        return first(
            !stolen.rotated && stolen.reason === 'client_proof_invalid' ? undefined : `a rotation with another key answered ${JSON.stringify(stolen)}, where it writes nothing and says why`,
            moved.rotated ? undefined : `the rotation answered ${JSON.stringify(moved)}, where the old key is the row's`,
            typeof read !== 'string' && read.key?.clientKeyThumbprint === NEXT_KEY.thumbprint && read.key.previousKeyThumbprint === KEY_THUMBPRINT && read.key.previousKeyUntil?.getTime() === until
                ? undefined : `read ${JSON.stringify(read)} after the rotation, where the new key is the row's and the old one its previous until ${until}`,
        );
    });
    await run(STEP.edgeCredential, async () => {
        const childHash = bearerSecretHash(EDGE_CHILD);
        const tokenHash = bearerSecretHash(EDGE_TOKEN);
        const now = SESSION_AT.getTime() + 1_000;
        const mother = await sessions.forSubject(EDGE_SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(EDGE_MOTHER), createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) }));
        const [family] = await db.insert(oauthRefreshFamilies).values({ subject: EDGE_SUBJECT, clientId: 'https://mcp-host.service-role.example/client.json', redirectClass: 'https',
            resource: 'https://edge.service-role.example/mcp', scope: 'genesysbrain', createdAt: SESSION_AT, renewedAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) })
            .returning({ refreshFamilyId: oauthRefreshFamilies.refreshFamilyId });
        await db.insert(authenticationSessions).values([
            { tokenHash: childHash, subject: EDGE_SUBJECT, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000), profile: 'unbound', sessionUse: 'data', audience: 'edge-rest', parentSessionId: mother },
            { tokenHash, subject: EDGE_SUBJECT, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000), profile: 'unbound', sessionUse: 'data', audience: 'edge-mcp', refreshFamilyId: family.refreshFamilyId },
        ]);
        const [child] = await liveEdgeCredential(db, { tokenHash: childHash, at: now, audience: 'edge-rest' });
        const [token] = await liveEdgeCredential(db, { tokenHash, at: now, audience: 'edge-mcp' });
        const crossed = await liveEdgeCredential(db, { tokenHash, at: now, audience: 'edge-rest' });
        return first(
            child?.subject === EDGE_SUBJECT && child.refreshFamilyId === null ? undefined : `read ${JSON.stringify(child)}, where the child of ${mother} is live`,
            token?.refreshFamilyId === family.refreshFamilyId ? undefined : `read ${JSON.stringify(token)}, where the token of ${family.refreshFamilyId} is live`,
            crossed.length === 0 ? undefined : `read ${JSON.stringify(crossed)} for the REST edge, where the token is the MCP's`,
        );
    });
    await run(STEP.edgeTokenMint, async () => {
        const at = SESSION_AT.getTime() + 2_000;
        const mother = { tokenHash: bearerSecretHash(EDGE_MOTHER), at, thumbprint: KEY_THUMBPRINT };
        const childHash = bearerSecretHash(EDGE_MINTED);
        const stolen = await mintEdgeChild(db, { mother: { ...mother, thumbprint: NEXT_KEY.thumbprint }, tokenHash: childHash });
        const minted = await mintEdgeChild(db, { mother, tokenHash: childHash });
        const [read] = await liveEdgeCredential(db, { tokenHash: childHash, at, audience: 'edge-rest' });
        await sessions.forSubject(EDGE_SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: bearerSecretHash(EDGE_ADMIN), createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const ofAdmin = await mintEdgeChild(db, { mother: { ...mother, tokenHash: bearerSecretHash(EDGE_ADMIN) }, tokenHash: bearerSecretHash(`${EDGE_MINTED}x`) });
        return first(
            !stolen.minted && stolen.reason === 'client_proof_invalid' ? undefined : `a mint under another key answered ${JSON.stringify(stolen)}, where it writes nothing and says why`,
            minted.minted && minted.expiresAt.getTime() === at + 900_000 ? undefined : `the mint answered ${JSON.stringify(minted)}, where the mother is live, of the data plane, an hour from her end`,
            minted.minted && read?.sessionId === minted.sessionId ? undefined : `read ${JSON.stringify(read)}, where the child just minted is live`,
            !ofAdmin.minted && ofAdmin.reason === 'admin_session' ? undefined : `a mint from the administrator's session answered ${JSON.stringify(ofAdmin)}, where it writes nothing`,
        );
    });
    await run(STEP.edgeAdmission, async () => {
        const now = SESSION_AT.getTime() + 1_000;
        const child = { tokenHash: bearerSecretHash(EDGE_CHILD), at: now, audience: 'edge-rest' } as const;
        const admitted = await readEdgeAdmission(db, space, child, 'e'.repeat(64));
        // A page named, the document's session read in the same statement: of a document the core holds none of, none.
        const paged = await readEdgeAdmission(db, space, child, 'e'.repeat(64), null, NAMED_PAGE);
        const bound = await readEdgeAdmission(db, space, { ...child, tokenHash: bearerSecretHash(EDGE_MOTHER) }, 'e'.repeat(64));
        // A memory named as replaced, the Space of its document read beside the facts: of a document none holds, no candidate.
        const replacing = await readEdgeAdmission(db, space, child, 'e'.repeat(64), null, null, NO_DOCUMENT);
        const job = await readEdgeJob(db, { projectId: PROJECT, jobId: JOB(0x7f) }, child);
        const stagedJob = await readEdgeJob(db, { projectId: PROJECT, jobId: JOB(0x7f), laterStages: true }, child);
        const boundJob = await readEdgeJob(db, { projectId: PROJECT, jobId: JOB(0x7f) }, { ...child, tokenHash: bearerSecretHash(EDGE_MOTHER) });
        const alone = await readEdgeCredential(db, child);
        const boundAlone = await readEdgeCredential(db, { ...child, tokenHash: bearerSecretHash(EDGE_MOTHER) });
        // The MCP host's token, whose statements read its host's app, which the REST edge's do not.
        const hosted = { ...child, tokenHash: bearerSecretHash(EDGE_TOKEN), audience: 'edge-mcp' } as const;
        const hostedAdmitted = await readEdgeAdmission(db, space, hosted, 'e'.repeat(64));
        // A call of its host's, named by every key it may have been written under: each made its caller's in the statement, and none's job there.
        const hostedCall = await readEdgeAdmission(db, space, hosted, ['a', 'b'].map((digit) => ({ keyDigest: digit.repeat(64), memories: [digit.repeat(32)] })));
        if (hostedCall.credential === null || hostedCall.job !== null || hostedCall.receiptTicket === null || !/^[a-f0-9]{64}$/.test(hostedCall.operationKey)) {
            return `admitted ${JSON.stringify(hostedCall)} by a call's keys, where the host's token is live and no job of them is there`;
        }
        const hostedJob = await readEdgeJob(db, { projectId: PROJECT, jobId: JOB(0x7f) }, hosted);
        // The tags a payload copies, read in clear by the edge: a holder of each its subject reads in clear, none of a tag no row holds; the host's levels at the MCP.
        const copying = await readEdgeAdmission(db, space, child, 'e'.repeat(64), null, null, null, COPIED_TAGS);
        const hostedCopying = await readEdgeAdmission(db, space, hosted, 'e'.repeat(64), null, null, null, COPIED_TAGS);
        if (copying.credential === null || copying.copied?.holders.length !== COPIED_TAGS.length || copying.copied.holders.some(([, holder]) => holder !== null)
            || hostedCopying.credential === null || hostedCopying.copyLevels.host !== 'unverified') {
            return `admitted ${JSON.stringify([copying, hostedCopying])} with tags copied of no row, where none has a holder and the host's levels are read`;
        }
        return first(
            admitted.credential !== null && admitted.credential.subject === EDGE_SUBJECT && admitted.incarnationId !== null ? undefined : `admitted ${JSON.stringify(admitted)}, where the child is live in a live project`,
            paged.credential !== null && paged.documentSession === null ? undefined : `admitted ${JSON.stringify(paged)} with a page named, where no document of it is held`,
            replacing.credential !== null && replacing.candidates?.length === 0 ? undefined : `admitted ${JSON.stringify(replacing)} naming a memory none holds, where it reads no candidate`,
            bound.credential === null && bound.bound ? undefined : `read ${JSON.stringify(bound)} for the mother's digest, where it is a bound credential's`,
            job.credential !== null && job.credential.subject === EDGE_SUBJECT && job.job === null ? undefined : `read ${JSON.stringify(job)}, where the child holds and no job of its is there`,
            stagedJob.credential !== null && stagedJob.job === null ? undefined : `read ${JSON.stringify(stagedJob)} with the later stages asked for, where the child holds and no job of its is there`,
            boundJob.credential === null && boundJob.bound ? undefined : `read ${JSON.stringify(boundJob)} for the mother's digest`,
            alone.credential !== null && alone.credential.subject === EDGE_SUBJECT ? undefined : `read ${JSON.stringify(alone)} alone, where the child is live`,
            boundAlone.credential === null && boundAlone.bound ? undefined : `read ${JSON.stringify(boundAlone)} alone for the mother's digest`,
            hostedAdmitted.credential !== null && hostedAdmitted.credential.subject === EDGE_SUBJECT && hostedAdmitted.credential.family !== null && hostedAdmitted.hostApp === null
                ? undefined : `admitted ${JSON.stringify(hostedAdmitted)} for the MCP host's token, where it holds and its host has no app in the project`,
            hostedJob.credential !== null && hostedJob.credential.clientId !== null && hostedJob.job === null
                ? undefined : `read ${JSON.stringify(hostedJob)} for the MCP host's token, where it holds, its host named, and no job of its is there`,
        );
    });
    /** The fixture's Space among a reader's candidates, live and with its epoch, the subject a member of it or a key's none. */
    const holdsSpace = (view: ViewCandidates, subjectIsMember: boolean) => view.spaces.some((c) => c.facts.spaceId === SPACE && c.facts.subjectIsMember === subjectIsMember
        && c.facts.live && Number.isSafeInteger(c.currentEpoch));
    // The edge's admission of a search: the child's subject's project, the candidates, each with its epoch, and the masking's carry.
    await run(STEP.edgeSearchAdmission, async () => {
        const child = { tokenHash: bearerSecretHash(EDGE_CHILD), at: SESSION_AT.getTime() + 1_000, audience: 'edge-rest' } as const;
        const read = await readEdgeSearchFacts(db, { projectId: PROJECT }, child);
        const bound = await readEdgeSearchFacts(db, { projectId: PROJECT }, { ...child, tokenHash: bearerSecretHash(EDGE_MOTHER) });
        const hosted = await readEdgeSearchFacts(db, { projectId: PROJECT }, { ...child, tokenHash: bearerSecretHash(EDGE_TOKEN), audience: 'edge-mcp' });
        return first(
            read.credential?.subject === EDGE_SUBJECT && 'facts' in read && read.facts.project !== null && Number.isSafeInteger(read.carry.registryGeneration)
                && read.carry.view.spaces.some((c) => c.facts.spaceId === SPACE && c.facts.live && Number.isSafeInteger(c.currentEpoch)) && read.hostClear === null
                ? undefined : `read ${JSON.stringify(read)}, where the child is live, its project's Space a candidate with its epoch, the masking's carry read and no host's levels`,
            bound.credential === null && bound.bound ? undefined : `read ${JSON.stringify(bound)} for the mother's digest, where it is a bound credential's`,
            hosted.credential?.subject === EDGE_SUBJECT && 'facts' in hosted && hosted.hostApp === null && hosted.hostClear?.app === null && hosted.hostClear.host === 'unverified'
                ? undefined : `read ${JSON.stringify(hosted)} for the MCP host's token, where its host has no app in the project: no app, no level of its own, unverified`,
        );
    });
    await run(STEP.authorizationServer, async () => {
        const at = SESSION_AT.getTime() + 10_000;
        // The logout clock before this step's kills: a closure's attempt of this order began before them.
        const order = await sessions.logoutOrder();
        // Two flows, each to its decision: a denial, which mints nothing, and an approval, whose code its statement mints.
        const decided: Array<Awaited<ReturnType<typeof decideAuthorization>>> = [];
        for (const [n, approve] of [[1, false], [2, true]] as const) {
            await insertAuthorization(db, { ...HOST_CLIENT, stateHash: hostSecret(`state-${n}`), providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at });
            const flow = await takeProviderReturn(db, hostSecret(`state-${n}`), at + 1_000, REQUEST_LIFE_MS);
            if (flow === null) return `the provider's return of flow ${n} found no flow`;
            const consent = { consentTokenHash: hostSecret(`consent-${n}`), consentCookieHash: hostSecret(`cookie-${n}`) };
            if (!await recordSignIn(db, { authorizationId: flow.authorizationId, subject: HOST_SUBJECT, ...consent, at: at + 2_000 })) return `the sign-in of flow ${n} wrote nothing`;
            decided.push(await decideAuthorization(db, { ...consent, stateHash: hostSecret(`state-${n}`), at: at + 3_000, decision: approve ? { approve: true, codeHash: hostSecret('code') } : { approve: false } }));
        }
        // A third flow's return given back, as when the provider could not be asked: its state taken once again.
        await insertAuthorization(db, { ...HOST_CLIENT, stateHash: hostSecret('state-3'), providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at });
        const returned = await takeProviderReturn(db, hostSecret('state-3'), at + 1_000, REQUEST_LIFE_MS);
        if (returned === null) return 'the provider\'s return of flow 3 found no flow';
        await releaseProviderReturn(db, returned.authorizationId);
        if (await takeProviderReturn(db, hostSecret('state-3'), at + 1_500, REQUEST_LIFE_MS) === null) return 'the return given back was not taken again';
        const code = await readPresentedCode(db, hostSecret('code'));
        const redeemed = await sessions.forSubject(HOST_SUBJECT, 'mint', (tx) => tx.issueHostCredential({
            presented: { kind: 'code', codeHash: hostSecret('code'), clientId: HOST_CLIENT.clientId, redirectUri: HOST_CLIENT.redirectUri, resource: HOST_CLIENT.resource, familyId: '5e5e5e5e-5e5e-4e5e-8e5e-5e5e5e5e5e5e' },
            tokenHash: hostSecret('gbe-1'), refreshHash: hostSecret('refresh-1'), at: at + 4_000,
        }));
        const refresh = await readPresentedRefresh(db, hostSecret('refresh-1'), at + 5_000);
        const renew = (refreshName: string, n: number) => sessions.forSubject(HOST_SUBJECT, 'mint', (tx) => tx.issueHostCredential({
            presented: { kind: 'refresh', refreshHash: hostSecret(refreshName), clientId: HOST_CLIENT.clientId },
            tokenHash: hostSecret(`gbe-${n}`), refreshHash: hostSecret(`refresh-${n}`), at: at + 5_000 + n,
        }));
        const renewed = await renew('refresh-1', 2);
        const reused = await renew('refresh-1', 3);
        const replays = [await closeFamilyMadeBy(db, hostSecret('code'), at + 6_000), await closeFamilyOfRefresh(db, hostSecret('refresh-1'), at + 6_000)];
        const closed = await sessions.forSubject(HOST_SUBJECT, 'revoke', (tx) => tx.closeFamilies(at + 7_000, 'revoked'));
        const closure = await sessions.forSubject(HOST_SUBJECT, 'revoke', (tx) => tx.closeFamilies(at + 8_000, 'compromise', order));
        return first(
            decided[0]?.codeMinted === false && decided[1]?.codeMinted === true ? undefined : `the decisions answered ${JSON.stringify(decided)}, where the denial mints no code and the approval one`,
            code?.subject === HOST_SUBJECT && code.consumedAt === null ? undefined : `read ${JSON.stringify(code)}, where the approval's code is the subject's and unconsumed`,
            redeemed.issued ? undefined : `the redemption answered ${JSON.stringify(redeemed)}, where it mints`,
            refresh?.familyOpen === true && refresh.consumedAt === null ? undefined : `read ${JSON.stringify(refresh)}, where the refresh is live`,
            renewed.issued ? undefined : `the renewal answered ${JSON.stringify(renewed)}, where it mints`,
            !reused.issued && reused.reason === 'reused' ? undefined : `the refresh presented again answered ${JSON.stringify(reused)}, where it closes its family`,
            replays.every((r) => r === false) ? undefined : `the replays closed ${JSON.stringify(replays)}, where the family was closed already`,
            closed.families === 0 && !closed.begunBeforeKill ? undefined : `the killers closed ${closed.families} family, where the reuse had closed it`,
            closure.families === 0 && closure.begunBeforeKill ? undefined : `a closure's attempt of the order before the kills read ${JSON.stringify(closure)}, where it began before them`,
        );
    });
    await run(STEP.administrationCaller, async () => {
        const adminProof = { tokenHash: bearerSecretHash(ADMIN_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const caller = await readAdministrationCaller(db, adminProof, PROJECT);
        const administrator = await administratorOf(db, adminProof, PROJECT);
        // The project as a value of the statement that carries the condition, as a write names it off its own row.
        const asCarried = await administratorOf(db, adminProof, sql`${PROJECT}`);
        const ofTheDataPlane = await administratorOf(db, { ...proof, thumbprint: KEY_THUMBPRINT }, PROJECT);
        // Logged out, so that the subject's revocation below finds the data plane's session alone not revoked.
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the administrator's session was not logged out: ${JSON.stringify(loggedOut)}`,
            asCarried.map((row) => row.subject).join() === SUBJECT ? undefined : `the administrator of the project as a carried value is ${JSON.stringify(asCarried)}`,
            caller.session !== null && caller.session.use === 'admin' && caller.projectLive && caller.administers && caller.member
                ? undefined : `read ${JSON.stringify(caller)}, where the subject's administrator's session owns the live project and is a member of ${SPACE}`,
            administrator.map((row) => row.subject).join() === SUBJECT ? undefined : `the administrator a write selects from is ${JSON.stringify(administrator)}, where it is the subject`,
            ofTheDataPlane.length === 0 ? undefined : `the data plane's session made ${JSON.stringify(ofTheDataPlane)} an administrator of a write`,
        );
    });
    await run(STEP.discovery, async () => {
        const page = await discoverProjects(db, proof, { after: null, limit: 25 });
        const past = await discoverProjects(db, proof, { after: PROJECT, limit: 25 });
        // The session moved to the next key at its rotation: the fixture's key is another's now.
        const another = await discoverProjects(db, { ...proof, thumbprint: KEY_THUMBPRINT }, { after: null, limit: 25 });
        return first(
            page.session !== null && page.projects.map((p) => [p.projectId, p.role, p.administeredBy.join()].join()).join() === [PROJECT, 'owner', SUBJECT].join() && !page.more
                ? undefined : `discovered ${JSON.stringify(page)}, where the subject owns ${PROJECT} and administers it alone`,
            past.session !== null && past.projects.length === 0 ? undefined : `discovered ${JSON.stringify(past)} past the last project, where nothing is`,
            another.session === null && another.reason === 'client_proof_invalid' ? undefined : `discovered ${JSON.stringify(another)} under another key, where no session holds`,
        );
    });
    await run(STEP.apps, async () => {
        // An administrator's session of its own, logged out at the end as the caller's step's is.
        const adminProof = { tokenHash: bearerSecretHash(APPS_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const operation = { keyDigest: 'a'.repeat(64), fingerprint: 'b'.repeat(64) };
        const app = { appId: SECOND_APP, projectId: PROJECT, name: 'Second', kind: 'agent' as const, mcpClientId: null, clear: 'on_request' as const, requestsPerMinute: 60, at: adminProof.at, operation };
        const created = await createApp(db, adminProof, app);
        const again = await createApp(db, adminProof, { ...app, appId: `app_${'5f'.repeat(12)}` });
        const named = await readAppOperation(db, adminProof, PROJECT, SUBJECT, operation.keyDigest);
        const page = await listApps(db, adminProof, PROJECT, null, 10);
        const read = await getApp(db, adminProof, PROJECT, SECOND_APP);
        const updated = await updateApp(db, adminProof, PROJECT, SECOND_APP, 1, { name: 'Renamed', limits: { requestsPerMinute: null } });
        const anyRevision = await updateApp(db, adminProof, PROJECT, SECOND_APP, null, { clear: 'forbidden' });
        // A host's app approved for the clear, its audit line beside; asked again, approved still; an agent's app has no host to approve.
        const host = await createApp(db, adminProof, {
            ...app, appId: HOST_APP, name: 'Host', kind: 'mcp_client', mcpClientId: 'https://host.example/client.json', operation: { keyDigest: 'c'.repeat(64), fingerprint: 'd'.repeat(64) },
        });
        const approved = await updateApp(db, adminProof, PROJECT, HOST_APP, null, { approval: 'approved' });
        const approvedAgain = await updateApp(db, adminProof, PROJECT, HOST_APP, null, { approval: 'approved' });
        const agentApproved = await updateApp(db, adminProof, PROJECT, SECOND_APP, null, { approval: 'approved' });
        const hostRemoved = await deleteApp(db, adminProof, PROJECT, HOST_APP, adminProof.at);
        const removed = await deleteApp(db, adminProof, PROJECT, SECOND_APP, adminProof.at);
        const removedAgain = await deleteApp(db, adminProof, PROJECT, SECOND_APP, adminProof.at);
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the apps' session was not logged out: ${JSON.stringify(loggedOut)}`,
            created.created?.appId === SECOND_APP && created.caller.session !== null ? undefined : `the creation answered ${JSON.stringify(created)}`,
            again.created === null && again.named?.app.appId === SECOND_APP ? undefined : `the creation asked again answered ${JSON.stringify(again)}, where it names the first`,
            named.caller.session !== null && named.caller.administers && named.named?.app.appId === SECOND_APP && named.named.fingerprint === operation.fingerprint
                ? undefined : `the operation read again with its caller named ${JSON.stringify(named)}`,
            page.apps?.map((a) => a.appId).sort().join() === [APP, SECOND_APP].sort().join() ? undefined : `the page read ${JSON.stringify(page.apps)}`,
            read.app?.appId === SECOND_APP ? undefined : `the read found ${JSON.stringify(read.app)}`,
            updated.updated?.revision === 2 && updated.updated.name === 'Renamed' && anyRevision.updated?.revision === 3 ? undefined : `the updates answered ${JSON.stringify([updated, anyRevision])}`,
            host.created?.approval === 'unverified' && approved.updated?.approval === 'approved' && approvedAgain.updated?.approval === 'approved'
                && agentApproved.updated === null && agentApproved.noHost && hostRemoved.removed
                ? undefined : `the host's approvals answered ${JSON.stringify([host, approved, approvedAgain, agentApproved, hostRemoved])}`,
            removed.removed && removed.present && !removedAgain.removed && removedAgain.present ? undefined : `the removals answered ${JSON.stringify([removed, removedAgain])}`,
        );
    });
    await run(STEP.projectSettings, async () => {
        // An administrator's session of its own, logged out at the end; the switch left on and every category masked, as the stages' steps after read
        // them, the masking profile taken to a version that leaves the cities in clear and to the next, which masks every category again.
        const adminProof = { tokenHash: bearerSecretHash(SETTINGS_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        // Logged out whatever the statements met, so that a statement refused here leaves no session a later step finds.
        let off, on, same, ofTheDataPlane, loggedOut;
        try {
            off = await updateProjectSettings(db, adminProof, PROJECT, { recordExtraction: false, maskingOff: ['city'] });
            // A version its first stage masked under that profile, the cities in clear, which the next change withholds, its words by their
            // own statement (documentStages.ts, withheldWords): an id and a source of its own each run, its project's deletion taking it.
            const weaker = `doc_${randomUUID().replaceAll('-', '')}`;
            const weakerSource = `pdf_${weaker.slice(4, 20)}`;
            await db.transaction(async (tx) => {
                await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                         version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark, masked_off)
                                     VALUES (${PROJECT}, ${SPACE}, ${weaker}, 'subject', ${SUBJECT}, ${weakerSource}, 1, 1, 1, now(), 1, 'person',
                                         'document', ${'5c'.repeat(32)}, '{1,1,0}', '{city}')`);
                await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id)
                                     WHERE project_id = ${PROJECT} AND document_id = ${weaker}`);
            });
            on = await updateProjectSettings(db, adminProof, PROJECT, { recordExtraction: true, maskingOff: [] });
            // The profile alone, as it stands: the switch kept, no version written.
            same = await updateProjectSettings(db, adminProof, PROJECT, { maskingOff: [] });
            ofTheDataPlane = await updateProjectSettings(db, proof, PROJECT, { recordExtraction: false });
        } finally {
            loggedOut = await sessions.revoke(adminProof);
        }
        return first(
            loggedOut.revoked ? undefined : `the settings' session was not logged out: ${JSON.stringify(loggedOut)}`,
            off.settings?.recordExtraction === false && on.settings?.recordExtraction === true ? undefined : `the switch set answered ${JSON.stringify([off, on])}`,
            (on.settings?.withheld ?? 0) >= 1 ? undefined : `the change that masks the cities again withheld ${on.settings?.withheld}, where a version left them in clear`,
            off.settings?.masking.off.join() === 'city' && on.settings?.masking.version === (off.settings?.masking.version ?? 0) + 1 && on.settings?.masking.off.length === 0
                ? undefined : `the masking profile set answered ${JSON.stringify([off, on])}`,
            same.settings?.recordExtraction === true && same.settings?.masking.version === on.settings?.masking.version ? undefined : `the same profile again answered ${JSON.stringify(same)}`,
            ofTheDataPlane.settings === null && ofTheDataPlane.caller.session?.use === 'data' ? undefined : `the data plane's session answered ${JSON.stringify(ofTheDataPlane)}, where it writes nothing`,
        );
    });
    await run(STEP.policy, async () => {
        // An administrator's session of its own, logged out at the end; every family left on request and every name's release forbidden, as
        // the reads' steps after it find them.
        const adminProof = { tokenHash: bearerSecretHash(POLICY_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const before = await readPolicy(db, proof, PROJECT);
        const set = await changePolicy(db, adminProof, PROJECT, { families: { EMAIL: 'forbidden', PHONE: 'forbidden' }, release: { PERSON: 'on_request' } });
        const again = await changePolicy(db, adminProof, PROJECT, { families: { EMAIL: 'forbidden' } });
        const ofTheDataPlane = await changePolicy(db, proof, PROJECT, { families: { DOB: 'forbidden' } });
        const read = await readPolicy(db, proof, PROJECT);
        const back = await changePolicy(db, adminProof, PROJECT, { families: { EMAIL: 'on_request', PHONE: 'on_request' }, release: { PERSON: 'forbidden' } });
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the policy's session was not logged out: ${JSON.stringify(loggedOut)}`,
            before.caller.session !== null && Object.values(before.switches.families).every((level) => level === 'on_request')
                && Object.values(before.switches.release).every((level) => level === 'forbidden') ? undefined : `read ${JSON.stringify(before)}, where no switch is set`,
            set.changed.join() === 'EMAIL,PERSON,PHONE' && set.switches?.families.EMAIL === 'forbidden' && set.switches.families.PHONE === 'forbidden'
                && set.switches.release.PERSON === 'on_request' ? undefined : `the switches set answered ${JSON.stringify(set)}`,
            again.changed.length === 0 && again.switches?.families.EMAIL === 'forbidden' ? undefined : `the switch set again answered ${JSON.stringify(again)}, where it writes nothing`,
            ofTheDataPlane.changed.length === 0 && ofTheDataPlane.caller.session?.use === 'data' ? undefined : `the data plane's session answered ${JSON.stringify(ofTheDataPlane)}, where it writes nothing`,
            read.switches.families.EMAIL === 'forbidden' && read.switches.families.DOB === 'on_request' && read.switches.release.PERSON === 'on_request' ? undefined
                : `read ${JSON.stringify(read)} after the changes`,
            back.changed.join() === 'EMAIL,PERSON,PHONE' && Object.values(back.switches?.families ?? {}).every((level) => level === 'on_request')
                && back.switches?.release.PERSON === 'forbidden' ? undefined : `the switches set back answered ${JSON.stringify(back)}`,
        );
    });
    await run(STEP.deletions, async () => {
        // An administrator's session of its own, logged out at the end; a project of the subject's with two Spaces, one deleted, then the
        // project, each asked again; a document of the Space no step after reads deleted by the administrator, the Space's counter moved
        // behind its caller. The worker deletes the project's Space left, then its row.
        const adminProof = { tokenHash: bearerSecretHash(DELETIONS_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        await db.execute(sql`INSERT INTO core.projects (project_id, owner_id, project_name, created_by, creation_key_digest, creation_fingerprint)
                             VALUES (${GONE_PROJECT}, ${SUBJECT}, 'Gone', ${SUBJECT}, ${'74'.repeat(32)}, ${'75'.repeat(32)})`);
        await db.execute(sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, created_by, creation_key_digest, creation_fingerprint)
                             VALUES (${GONE_PROJECT}, ${GONE_SPACE}, 'Gone', ${SUBJECT}, ${'6d'.repeat(32)}, ${'6e'.repeat(32)}),
                                    (${GONE_PROJECT}, ${LEFT_SPACE}, 'Left', ${SUBJECT}, ${'76'.repeat(32)}, ${'77'.repeat(32)})`);
        await db.execute(sql`INSERT INTO core.apps (project_id, app_id, name, kind, created_by, idempotency_key_digest, request_fingerprint)
                             VALUES (${GONE_PROJECT}, ${GONE_APP}, 'Gone', 'agent', ${SUBJECT}, ${'6f'.repeat(32)}, ${'70'.repeat(32)})`);
        await db.execute(sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids, operations, name, held_by,
                                 created_at, expires_at, lineage_id, idempotency_key_digest, request_fingerprint)
                             SELECT ${GONE_KEY}, ${GONE_PROJECT}, ${GONE_APP}, ${'71'.repeat(32)}, k.client_key_jwk, k.client_key_thumbprint, ARRAY[${GONE_SPACE}]::text[], k.operations,
                                 'Gone', ${SUBJECT}, now(), now() + interval '1 day', ${GONE_KEY}, ${'72'.repeat(32)}, ${'73'.repeat(32)}
                             FROM core.api_keys k WHERE k.project_id = ${PROJECT} LIMIT 1`);
        const space = await deleteSpace(db, adminProof, GONE_PROJECT, GONE_SPACE, adminProof.at);
        const spaceAgain = await deleteSpace(db, adminProof, GONE_PROJECT, GONE_SPACE, adminProof.at);
        const project = await deleteProject(db, adminProof, GONE_PROJECT, adminProof.at);
        const projectAgain = await deleteProject(db, adminProof, GONE_PROJECT, adminProof.at);
        await db.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
                             VALUES (${PROJECT}, ${SPACE}, ${ASKED_DOCUMENT}, 'subject', ${SUBJECT}, ${`pdf_${'d0'.repeat(8)}`}, 1)`);
        // Its session out whatever the deletion came to: one a control refuses, its records unread, leaves none behind it.
        const asked = eraseDocument(db, { projectId: PROJECT, documentId: ASKED_DOCUMENT, asked: { proof: adminProof, clusterId: SPACE } });
        const loggedOut = await asked.then(() => sessions.revoke(adminProof), async (error: unknown) => { await sessions.revoke(adminProof); throw error; });
        const document = await asked;
        // The worker's, once the administrator's session is out, so that a control refusing them leaves none: its instant once each mark is
        // due, the mark at the session's instant or at the row's making, whichever is later; a step of the Space's put off, its pause
        // already past, its row holding it until the step that takes it again clears it; the project's the same.
        const markDue = () => Math.max(adminProof.at, Date.now()) + DELETION_KEPT_MS + 1_000;
        await putOffPurge(db, new PurgeStepFailure({ projectId: GONE_PROJECT, spaceId: GONE_SPACE, endUserId: null }, 0, true, new DeletionFailure('55P03')), Date.now() - 1);
        const [spaceOff] = await db.execute<{ attempts: number; failure: string | null }>(sql`SELECT purge_attempts AS attempts, purge_failure AS failure
                                                                                          FROM core.clusters WHERE project_id = ${GONE_PROJECT} AND cluster_id = ${GONE_SPACE}`);
        const marked = earliestDue(await nextDeletionDue(db, END_USER_KEPT_MS));
        const purged = await purgeDeletedSpace(db, markDue(), INGEST_QUEUE_BATCH, KEEPS);
        const none = await purgeDeletedSpace(db, markDue(), INGEST_QUEUE_BATCH, KEEPS);
        // The upkeep the deletion asked, and a Space's asked of the project's own: each claimed, its lease renewed, run as the role under its
        // MAINTAIN on a connection of its own, its bounds set there before each run as the worker's runner sets them, and served; one put
        // off and let go, then the next instant due read, none. An account taken for good has a round of the indexes that keep it begun once its tables
        // are asked, each rebuilt under the same MAINTAIN, and what a rebuild cut short left on a table of theirs dropped by the function that may.
        await db.transaction((tx) => askUpkeep(tx, { roots: ACCOUNT_ROOTS, spaces: [{ projectId: PROJECT, clusterId: SPACE }] }));
        const beside = await leftBeside(session, 'logout_epochs_pk');
        let served = 0;
        let rebuilt = 0;
        let putOff = 0;
        let lost = 0;
        let shared = false;
        const maintenance = session();
        try {
            for (;;) {
                await beginRound(db, Date.now());
                const claim = await claimUpkeep(db, Date.now(), randomUUID(), 60_000);
                if (claim === null) break;
                if (putOff === 0) {
                    putOff += 1;
                    await releaseUpkeep(db, claim, 'snapshot_held', Date.now() - 1);
                    continue;
                }
                if (!await renewUpkeep(db, claim, Date.now() + 60_000)) lost += 1;
                await boundMaintenance(maintenance.db, UPKEEP_STATEMENTS);
                if (await runUpkeep(maintenance.db, claim) === 'served') {
                    served += 1;
                    rebuilt += claim.kind === 'index' ? 1 : 0;
                }
                await endUpkeep(db, claim, Date.now());
            }
            shared = await sharedWithAMaking(db, session, 'memories');
        } finally {
            await maintenance.close();
        }
        const due = [await nextUpkeepDue(db), await nextRound(db, Date.now())];
        await putOffPurge(db, new PurgeStepFailure({ projectId: GONE_PROJECT, spaceId: null, endUserId: null }, 0, true, new DeletionFailure('57014')), Date.now() - 1);
        const steps = [await purgeDeletedProject(db, markDue(), INGEST_QUEUE_BATCH), await purgeDeletedProject(db, markDue(), INGEST_QUEUE_BATCH), await purgeDeletedProject(db, markDue(), INGEST_QUEUE_BATCH)];
        // No mark left due: the day's batch the document's deletion fed is the batch's, past its day.
        const after = await nextDeletionDue(db, END_USER_KEPT_MS);
        const left = earliestDue({ ...after, retiring: null });
        await db.execute(sql`DELETE FROM core.creation_receipts WHERE created_by = ${SUBJECT}`);
        await db.execute(sql`DELETE FROM core.upkeep_asks`);
        return first(
            loggedOut.revoked ? undefined : `the deletions' session was not logged out: ${JSON.stringify(loggedOut)}`,
            space.deleted && space.keysRevoked === 1 && !spaceAgain.deleted && project.owner && project.deleted && projectAgain.caller.session !== null
                && !projectAgain.caller.projectLive ? undefined : `the deletions answered ${JSON.stringify([space, spaceAgain, project, projectAgain])}`,
            purged?.spaceId === GONE_SPACE && none === null && steps[0]?.spaceId === LEFT_SPACE && steps[1]?.projectId === GONE_PROJECT && steps[1].spaceId === null
                && steps[2] === null && marked !== null && left === null && spaceOff?.attempts === 1 && spaceOff.failure === 'lock_held' ? undefined
                : `the worker's deletions answered ${JSON.stringify([spaceOff, marked, purged, none, ...steps, left])}`,
            served > 5 && rebuilt > 5 && beside && shared && putOff === 1 && lost === 0 && due.every((at) => at === null) ? undefined
                : `the upkeep served ${served}, ${rebuilt} of them indexes, lost ${lost} leases renewing, put off ${putOff}, and read ${String(due)} as the next due; a rebuild cut short ${beside ? 'left' : 'did not leave'} an index beside, and a table was ${shared ? '' : 'not '}shared with a Space's making`,
            document.erased && document.caller?.session !== null && document.caller?.session !== undefined && document.caller.administers ? undefined : `the document's deletion answered ${JSON.stringify(document)}, where the Space holds it`,
        );
    });
    await run(STEP.people, async () => {
        // An administrator's session of its own, logged out at the end; the person's grant and membership are the project's, deleted with it.
        const adminProof = { tokenHash: bearerSecretHash(PEOPLE_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const granted = await addAdministrator(db, adminProof, PROJECT, PERSON, adminProof.at);
        const grantedAgain = await addAdministrator(db, adminProof, PROJECT, PERSON, adminProof.at + 1_000);
        const grant = await readGrant(db, adminProof, PROJECT, PERSON);
        const added = await addMember(db, adminProof, PROJECT, SPACE, PERSON, adminProof.at);
        const addedAgain = await addMember(db, adminProof, PROJECT, SPACE, PERSON, adminProof.at + 1_000);
        const membership = await readMembership(db, adminProof, PROJECT, SPACE, PERSON);
        const firstOf = await listAdministrators(db, adminProof, PROJECT, null, 1);
        const restOf = await listAdministrators(db, adminProof, PROJECT, firstOf.last, 10);
        const firstIn = await listMembers(db, adminProof, PROJECT, SPACE, null, 1);
        const restIn = await listMembers(db, adminProof, PROJECT, SPACE, firstIn.last, 10);
        const removal = () => removeMember(db, adminProof, PROJECT, SPACE, PERSON, adminProof.at + 2_000);
        const removals = [await removal(), await removal()];
        const end = () => sessions.forSubject(PERSON, 'revoke', (tx) => tx.endGrant({ proof: adminProof, projectId: PROJECT, at: adminProof.at + 2_000 }));
        const ends = [await end(), await end()];
        const loggedOut = await sessions.revoke(adminProof);
        const given = new Date(adminProof.at).getTime();
        return first(
            loggedOut.revoked ? undefined : `the people's session was not logged out: ${JSON.stringify(loggedOut)}`,
            [granted, grantedAgain, grant].every((a) => a.administrator?.subject === PERSON && a.administrator.grantedBy === SUBJECT && a.administrator.grantedAt?.getTime() === given)
                ? undefined : `the administrator added answered ${JSON.stringify([granted, grantedAgain, grant])}`,
            [added, addedAgain, membership].every((a) => a.space && a.member?.subject === PERSON && a.member.addedBy === SUBJECT && a.member.addedAt.getTime() === given)
                ? undefined : `the member added answered ${JSON.stringify([added, addedAgain, membership])}`,
            firstOf.entries[0]?.role === 'owner' && firstOf.more && restOf.known && restOf.entries.map((e) => e.subject).join() === PERSON ? undefined : `who administers read ${JSON.stringify([firstOf, restOf])}`,
            firstIn.space && firstIn.more && restIn.known && [...firstIn.entries, ...restIn.entries].map((m) => m.subject).sort().join() === [SUBJECT, PERSON].sort().join()
                ? undefined : `the members read ${JSON.stringify([firstIn, restIn])}`,
            removals.every((r) => r.space) && removals.map((r) => r.removed).join() === 'true,false' ? undefined : `the member's removals answered ${JSON.stringify(removals)}`,
            ends.every((e) => e.callerOk && !e.owner) && ends.map((e) => e.ended).join() === 'true,false' ? undefined : `the grant's ends answered ${JSON.stringify(ends)}`,
        );
    });
    // The closing grants as the role (closingGrants.ts): one of the Space and one of a type the step declares, the first asked again with its
    // key and its operation read on its own; one naming a key of no lineage of the project, refused; a page and the next; each deleted, the
    // first again. The type goes with the step, the grants' audit lines with the project.
    await run(STEP.closingGrants, async () => {
        const adminProof = { tokenHash: bearerSecretHash(GRANTS_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const [declared] = await db.execute<{ type: string }>(sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
                             VALUES (${PROJECT}, ${GRANTED_TYPE}, 1, 'declared', 'A scope of a closing grant.',
                                     ${JSON.stringify([{ name: 'site', type: 'string', description: 'The site.', required: false }])}::jsonb, '[]'::jsonb, 'each', '[]'::jsonb)
                             RETURNING type_id AS type`);
        const typeId = declared?.type ?? null;
        const give = (grantId: string, scope: { readonly typeId: string | null; readonly spaceId: string | null }, operation: string, writers = [APP, KEY_ID]) =>
            createClosingGrant(db, adminProof, { grantId, projectId: PROJECT, writers, ...scope, at: adminProof.at, operation: { keyDigest: operation.repeat(64), fingerprint: operation.repeat(64) } });
        const ofSpace = await give(GRANTS[0], { typeId: null, spaceId: SPACE }, 'a');
        const again = await give(GRANTS[2], { typeId: null, spaceId: SPACE }, 'a');
        const ofType = await give(GRANTS[1], { typeId, spaceId: null }, 'b');
        const refused = await give(GRANTS[2], { typeId: null, spaceId: SPACE }, 'c', [APP, `key_${'00'.repeat(12)}`]);
        const named = await readClosingGrantOperation(db, adminProof, PROJECT, SUBJECT, 'a'.repeat(64));
        const page = await listClosingGrants(db, adminProof, PROJECT, null, 1);
        const next = await listClosingGrants(db, adminProof, PROJECT, page.grants?.[0]?.grantId ?? null, 10);
        const deletions = [await deleteClosingGrant(db, adminProof, PROJECT, GRANTS[0]), await deleteClosingGrant(db, adminProof, PROJECT, GRANTS[1]),
            await deleteClosingGrant(db, adminProof, PROJECT, GRANTS[0])];
        // The declarations as the role (typeDeclarations.ts): the type read by its id and a name by its own, its next version written with its
        // vocabulary, the same version again writing nothing, its first version closed, and both left to typed writes alone.
        const byId = await readDeclaration(db, adminProof, PROJECT, { typeId: typeId ?? `typ_${'0'.repeat(24)}` });
        const byName = await readDeclaration(db, adminProof, PROJECT, { typeName: 'gate_no_type' });
        const nextVersion = { ...byId.newest!, version: 2, typeId: typeId!, fields: [...byId.newest!.fields, { name: 'kind', type: 'string' as const, description: 'Its kind.', required: false, default: 'site' }] };
        const declaredVersion = await declareVersion(db, adminProof, PROJECT, nextVersion, adminProof.at, { entries: [], uncounted: [] });
        const twice = await declareVersion(db, adminProof, PROJECT, nextVersion, adminProof.at, { entries: [], uncounted: [] });
        const closed = await setTypeState(db, adminProof, PROJECT, typeId!, 1, 'closed');
        const kept = await setTypeWriters(db, adminProof, PROJECT, typeId!, true, { version: 1, state: 'open' });
        const [{ alike }] = await db.execute<{ alike: number }>(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS alike FROM core.record_types
            WHERE project_id = ${PROJECT} AND type_name = ${GRANTED_TYPE} AND typed_writes_only AND state = 'open'`) as unknown as [{ alike: number }];
        await db.execute(sql`DELETE FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${GRANTED_TYPE}`);
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the grants' session was not logged out: ${JSON.stringify(loggedOut)}`,
            ofSpace.created?.spaceId === SPACE && ofSpace.created.writers.join() === [APP, KEY_ID].join() && ofType.created?.typeId === typeId && typeId !== null
                ? undefined : `the grants given answered ${JSON.stringify([ofSpace, ofType])}`,
            again.created === null && again.named?.grant.grantId === GRANTS[0] && named.named?.grant.grantId === GRANTS[0] && named.caller.session !== null
                ? undefined : `the grant asked again answered ${JSON.stringify([again, named])}, where it names the first`,
            refused.created === null && refused.named === null && refused.absent.map((a) => a.place).join() === '1' && refused.scope
                ? undefined : `a key of no lineage of the project answered ${JSON.stringify(refused)}`,
            page.grants?.map((g) => g.grantId).join() === GRANTS[0] && next.grants?.map((g) => g.grantId).join() === GRANTS[1] ? undefined
                : `the grants read ${JSON.stringify([page.grants, next.grants])}`,
            deletions.map((d) => d.deleted).join() === 'true,true,false' && deletions.every((d) => d.caller.session !== null) ? undefined
                : `the deletions answered ${JSON.stringify(deletions)}`,
            byId.newest?.typeId === typeId && byName.newest === null && declaredVersion.declared?.version === 2 && twice.declared === null
                && closed.version?.state === 'closed' ? undefined : `the declarations answered ${JSON.stringify([byId.newest, byName.newest, declaredVersion.declared, twice.declared, closed.version])}`,
            kept.origin === 'declared' && kept.version?.version === 1 && kept.version.typedWritesOnly && kept.version.state === 'open' && alike === 2 ? undefined
                : `the type left to typed writes alone answered ${JSON.stringify([kept.origin, kept.version, alike])}, where both its versions hold the choice`,
        );
    });
    await run(STEP.delegation, async () => {
        // An administrator's session of its own, and a second administrator whose keys the killers revoke, so that the subject's
        // own key, which the steps after this one read, stays live. Every key of this step is the project's, deleted with it.
        const at = SESSION_AT.getTime() + 1_000;
        const adminProof = { tokenHash: bearerSecretHash(KEYS_BEARER), at, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        await db.execute(sql`INSERT INTO core.users (subject) VALUES (${SECOND_SUBJECT})`);
        await db.execute(sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${PROJECT}, ${SECOND_SUBJECT}, ${SUBJECT})`);
        const common = (keyId: string, op: string) => ({
            proof: adminProof, projectId: PROJECT, keyId, tokenHash: bearerSecretHash(`gbk_${keyId.slice(4)}${'k'.repeat(19)}`),
            clientKey: { jwk: SESSION_KEY.jwk, thumbprint: KEY_THUMBPRINT }, at, operation: { keyDigest: op.repeat(64), fingerprint: op.repeat(64) },
        });
        const scope = { appId: APP, name: null, spaceIds: [SPACE], readSpaceIds: [], operations: ['ingest'] as const, clear: 'on_request' as const, readClear: 'forbidden' as const, expiresAt: at + 3_600_000 };
        const issued = await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.delegate({ ...common(DELEGATED[0], '6'), ...scope, kind: 'issue' }));
        const askedAgain = await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.delegate({ ...common(DELEGATED[1], '6'), ...scope, kind: 'issue' }));
        const after = await readDelegationAfter(db, adminProof, PROJECT, '6'.repeat(64), DELEGATED[0], APP);
        const asked = await readKeyAsked(db, adminProof, PROJECT, { appId: APP, spaceIds: [SPACE], readSpaceIds: [], keyDigest: '6'.repeat(64), replaces: DELEGATED[0], at });
        const rotated = await sessions.forSubject(SUBJECT, 'mint', async (tx) => {
            const under = await tx.lockReplaced(adminProof, PROJECT, DELEGATED[0], '7'.repeat(64));
            return { under, written: await tx.delegate({ ...common(DELEGATED[2], '7'), ...scope, kind: 'rotation', replaces: DELEGATED[0], overlapEndsAt: at + 60_000 }) };
        });
        const adopted = await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.delegate({ ...common(DELEGATED[3], '8'), kind: 'adoption', replaces: DELEGATED[2] }));
        const page = await listKeysStatement(db, adminProof, PROJECT, null, 10);
        const one = await getKeyStatement(db, adminProof, PROJECT, DELEGATED[3]);
        const revoked = await revokeKeyStatement(db, adminProof, PROJECT, DELEGATED[3], at);
        // The killers: the common statement on the second administrator's keys in the project, and the bar's revocation in every project.
        const theirs = async (keyId: string, digest: string) => db.execute(sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids,
                operations, held_by, created_at, expires_at, lineage_id, idempotency_key_digest, request_fingerprint)
            VALUES (${keyId}, ${PROJECT}, ${APP}, ${bearerSecretHash(`gbk_${keyId.slice(4)}${'t'.repeat(19)}`)}, ${JSON.stringify(KEY_JWK)}::jsonb, ${KEY_THUMBPRINT},
                ${sql.param([SPACE])}::text[], ${sql.param(['ingest'])}::text[], ${SECOND_SUBJECT}, ${SESSION_AT.toISOString()}::timestamptz,
                ${new Date(SESSION_AT.getTime() + 3_600_000).toISOString()}::timestamptz, ${keyId}, ${digest.repeat(64)}, ${'9'.repeat(64)})`);
        await theirs(DELEGATED[4], 'a');
        const killed = await sessions.forSubject(SECOND_SUBJECT, 'revoke', (tx) => tx.kill({ proof: adminProof, projectId: PROJECT, at }));
        await theirs(DELEGATED[5], 'b');
        const everywhere = await sessions.forSubject(SECOND_SUBJECT, 'revoke', (tx) => tx.revokeKeys(at, { kind: 'system', id: 'service-role' }));
        const loggedOut = await sessions.revoke(adminProof);
        const account = await readBarAccount(db, SECOND_SUBJECT, at);
        return first(
            loggedOut.revoked ? undefined : `the delegation's session was not logged out: ${JSON.stringify(loggedOut)}`,
            account.barriers === 0 && account.keysNotRevoked === 0 && account.liveSessions === 0 ? undefined : `the bar's account read ${JSON.stringify(account)} of a subject neither barred nor holding a key`,
            issued.written?.keyId === DELEGATED[0] && askedAgain.written === null ? undefined : `the issue answered ${JSON.stringify([issued, askedAgain])}`,
            after.operation?.key.keyId === DELEGATED[0] && after.caller.session !== null ? undefined : `the read after nothing found ${JSON.stringify(after.operation)}`,
            asked.caller.session !== null && asked.appLive && asked.spacesGone.spaces === null && asked.spacesGone.readSpaces === null && asked.operation?.key.keyId === DELEGATED[0] && asked.replaced?.keyId === DELEGATED[0]
                && asked.heir === null && asked.madeAt === at ? undefined : `the dry run's read found ${JSON.stringify(asked)}, where it reads the key its operation made, the key it names, no heir, the instant`,
            rotated.under.callerOk && rotated.under.key?.keyId === DELEGATED[0] && rotated.written.written?.replaces === DELEGATED[0] ? undefined : `the rotation answered ${JSON.stringify(rotated)}`,
            adopted.written?.replaces === DELEGATED[2] && 'replaced' in adopted && adopted.replaced?.revokedAt !== null ? undefined : `the adoption answered ${JSON.stringify(adopted)}`,
            page.keys !== null && page.keys.map((k) => k.keyId).join() === [KEY_ID, DELEGATED[0], DELEGATED[2], DELEGATED[3]].join() && one.key?.keyId === DELEGATED[3] ? undefined : `the reads found ${JSON.stringify([page.keys?.map((k) => k.keyId), one.key?.keyId])}`,
            revoked.revoked === 2 && revoked.present && !revoked.moved ? undefined : `the revocation answered ${JSON.stringify(revoked)}`,
            killed.callerOk && killed.keysRevoked === 1 && everywhere === 1 ? undefined : `the killers answered ${JSON.stringify([killed, everywhere])}`,
        );
    });
    await run(STEP.creations, async () => {
        const creator = { tokenHash: bearerSecretHash(CREATOR_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: creator.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const projectOperation = { keyDigest: '5e'.repeat(32), fingerprint: '5a'.repeat(32) };
        const spaceOperation = { keyDigest: '5b'.repeat(32), fingerprint: '5c'.repeat(32) };
        const project = await db.transaction((tx) => writeProject(tx, {
            proof: creator, projectId: MADE_PROJECT, name: 'A project made', operation: projectOperation, root: { keyId: WRAP_KID, ciphertext: wrapBytes(41) },
        }));
        // The operation again under another id: the row its operation names is another's, and nothing is written, the root neither.
        const taken = await db.transaction((tx) => writeProject(tx, {
            proof: creator, projectId: `${MADE_PROJECT}-again`, name: 'A project made', operation: projectOperation, root: { keyId: WRAP_KID, ciphertext: wrapBytes(42) },
        }));
        const stolen = await db.transaction((tx) => writeProject(tx, {
            proof: { ...creator, thumbprint: NEXT_KEY.thumbprint }, projectId: `${MADE_PROJECT}-stolen`, name: 'A project made',
            operation: { keyDigest: '5d'.repeat(32), fingerprint: '5a'.repeat(32) }, root: { keyId: WRAP_KID, ciphertext: wrapBytes(43) },
        }));
        const space = await makeSpace(db, {
            proof: creator, projectId: MADE_PROJECT, spaceId: MADE_SPACE, name: 'A Space made', description: null, operation: spaceOperation,
            epochKey: { keyId: WRAP_KID, ciphertext: wrapBytes(44) },
        }, SUBJECT, () => 20_000);
        const madeProject = await readProjectCreation(db, creator, SUBJECT, projectOperation.keyDigest);
        const madeSpace = await readSpaceCreation(db, creator, MADE_PROJECT, SUBJECT, spaceOperation.keyDigest);
        const loggedOut = await sessions.revoke(creator);
        // The project takes its Space and both wraps with it; the receipts its two creations wrote go by hand.
        await db.execute(sql`DELETE FROM core.projects WHERE project_id = ${MADE_PROJECT}`);
        const receipts = await db.execute<{ made: string }>(sql`DELETE FROM core.creation_receipts WHERE created_by = ${SUBJECT} RETURNING made`);
        return first(
            project.kind === 'created' ? undefined : `the project's creation came to ${JSON.stringify(project)}, where it writes the project`,
            taken.kind === 'operation_taken' ? undefined : `the operation asked again came to ${JSON.stringify(taken)}, where its row is another's`,
            stolen.kind === 'not_admitted' ? undefined : `another key's proof came to ${JSON.stringify(stolen)}, where it writes nothing`,
            space.kind === 'created' ? undefined : `the Space's creation came to ${JSON.stringify(space)}, where it writes the Space`,
            typeof madeProject.caller !== 'string' && madeProject.caller.use === 'admin' && madeProject.found?.projectId === MADE_PROJECT && madeProject.found.ownerId === SUBJECT
                && madeProject.found.rootWrapped && madeProject.found.fingerprint === projectOperation.fingerprint
                ? undefined : `read ${JSON.stringify(madeProject)} by its operation, where the project is ${MADE_PROJECT}, its root wrapped, its caller the creator's session`,
            madeSpace.caller.session !== null && madeSpace.caller.administers && madeSpace.found?.spaceId === MADE_SPACE && madeSpace.found.epochKeyWrapped
                ? undefined : `read ${JSON.stringify(madeSpace)} by its operation, where the Space is ${MADE_SPACE}, its epoch key wrapped, its caller the project's owner`,
            loggedOut.revoked ? undefined : `the creator's session was not logged out: ${JSON.stringify(loggedOut)}`,
            receipts.map((r) => r.made).sort().join() === 'project,space' ? undefined : `the creations kept ${JSON.stringify(receipts)}, where each keeps its key`,
        );
    });
    const keyProof = { tokenHash: bearerSecretHash(KEY_BEARER), thumbprint: KEY_THUMBPRINT, at: SESSION_AT.getTime() + 1_000 };
    await run(STEP.apiKeyRead, async () => {
        const read = await readApiKey(db, keyProof);
        const another = await readApiKey(db, { ...keyProof, thumbprint: NEXT_KEY.thumbprint });
        return first(
            read.key?.keyId === KEY_ID && read.key.heldBy === SUBJECT && read.key.clear.app === 'on_request'
                ? undefined : `read ${JSON.stringify(read)}, where the key is ${KEY_ID}, held by the subject, of an app that asks for the clear`,
            another.key === null && another.reason === 'client_proof_invalid' ? undefined : `read ${JSON.stringify(another)} under another client's key, where it says so`,
        );
    });
    // The key's mint of an end user, under the operation `op`: her row, which the first statements below find, written once.
    await run(STEP.endUsers, async () => {
        const op = 'e5'.repeat(32);
        const none = await readEndUserCreation(db, keyProof, op);
        const written = await writeEndUser(db, keyProof, { projectId: PROJECT, endUserId: END_USER, keyDigest: op });
        const again = await writeEndUser(db, keyProof, { projectId: PROJECT, endUserId: UNMINTED_END_USER, keyDigest: op });
        const found = await readEndUserCreation(db, keyProof, op);
        const outside = await writeEndUser(db, keyProof, { projectId: `${PROJECT}-other`, endUserId: UNMINTED_END_USER, keyDigest: 'e6'.repeat(32) });
        return first(
            none.key !== null && none.key.keyId === KEY_ID && none.found === null ? undefined : `read ${JSON.stringify(none)} before the mint, where the key holds and no end user is`,
            written.kind === 'created' && written.endUser.endUserId === END_USER ? undefined : `the mint came to ${JSON.stringify(written)}, where it writes ${END_USER}`,
            again.kind === 'operation_taken' ? undefined : `the mint asked again came to ${JSON.stringify(again)}, where the operation is taken`,
            found.key !== null && found.found?.endUserId === END_USER ? undefined : `read ${JSON.stringify(found)} after the mint, where ${END_USER} is found`,
            outside.kind === 'not_admitted' ? undefined : `the mint for another project came to ${JSON.stringify(outside)}, where nothing is written`,
        );
    });
    // The first statement in both forms: the credential with its client key, the project's facts, the candidates, each with its epoch, and what
    // the masker's call carries -- the roots, the registry's generation --; an opened tool's, the catalog's names.
    await run(STEP.searchFacts, async () => {
        const under = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { catalog: true });
        const plain = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof);
        const keyed = await readSearchFactsUnderApiKey(db, { projectId: PROJECT }, keyProof);
        const named = await readSearchFactsUnderApiKey(db, { projectId: PROJECT }, keyProof, { catalog: true });
        const asEndUser = await readSearchFactsUnderApiKey(db, { projectId: PROJECT, endUser: END_USER }, keyProof);
        const unminted = await readSearchFactsUnderApiKey(db, { projectId: PROJECT, endUser: UNMINTED_END_USER }, keyProof);
        const endUserRight = 'facts' in asEndUser && asEndUser.owner?.kind === 'app_end_user' && asEndUser.owner.id === `${asEndUser.key.appId}/${END_USER}`
            && 'facts' in keyed && keyed.owner?.kind === 'app' && keyed.owner.id === keyed.key.appId && 'facts' in unminted && unminted.owner === null;
        if (!endUserRight) return `read ${JSON.stringify([asEndUser, unminted])}, where ${END_USER} is minted for the key's app and ${UNMINTED_END_USER} is not`;
        const { project } = 'facts' in under ? under.facts : { project: null };
        const sessionRight = under.session?.sessionId === sessionId && 'facts' in under && project?.status === 'active' && project.subjectIsOwner && project.subjectIsAdministrator
            && Number.isSafeInteger(under.carry.registryGeneration) && holdsSpace(under.carry.view, true) && Array.isArray(under.catalog) && 'facts' in plain && plain.catalog === null;
        const keyRight = keyed.key?.keyId === KEY_ID && 'facts' in keyed && keyed.facts.subject === null && keyed.facts.project?.subjectIsOwner === false
            && holdsSpace(keyed.carry.view, false) && keyed.catalog === null && 'facts' in named && Array.isArray(named.catalog);
        return sessionRight && keyRight ? undefined : `read ${JSON.stringify([under.session === null ? null : [under.facts, under.carry, under.catalog], 'facts' in keyed ? [keyed.facts, keyed.carry, keyed.catalog] : keyed, 'facts' in named ? named.catalog : named])}, where both read the project, its Space with its epoch among the candidates and the carry, and the catalog's names where asked`;
    });
    // The feed's first statement in its three forms, a session's and a key's as its app and as its end user: the credential, the project, the
    // Spaces the gate reads and the identity classes' generation (spaceReadFacts.ts).
    await run(STEP.feedFacts, async () => {
        const session = await readFeedFactsUnderSession(db, { projectId: PROJECT }, proof);
        const keyed = await readFeedFactsUnderApiKey(db, { projectId: PROJECT }, keyProof);
        const hers = await readFeedFactsUnderApiKey(db, { projectId: PROJECT, endUser: END_USER }, keyProof);
        const read = [session, keyed, hers].map((r) => ('facts' in r ? [r.facts.project?.status, r.candidates.spaces.some((c) => c.facts.spaceId === SPACE), Number.isSafeInteger(r.generation)].join() : null));
        const owners = [keyed, hers].map((r) => (r.key === null ? null : `${r.key.keyId}:${r.owner?.kind}`)).join();
        return session.session?.sessionId === sessionId && owners === `${KEY_ID}:app,${KEY_ID}:app_end_user` && read.every((r) => r === 'active,true,true') ? undefined
            : `read ${JSON.stringify([read, owners])}, where the session and the key hold, the key reads as its app and as ${END_USER}, and each reads the project and its Space`;
    });
    // A conversation's creation: its first statement in its three forms, none made, then its write, once, and the made one read again.
    await run(STEP.conversations, async () => {
        const op = 'c7'.repeat(32);
        const none = await readConversationUnderSession(db, { projectId: PROJECT }, proof, { made: op });
        const written = await writeConversation(db, {
            projectId: PROJECT, spaceId: SPACE, conversationId: `conv_${'c7'.repeat(12)}`, credential: { kind: 'subject', proof }, keyDigest: op, fingerprint: 'c8'.repeat(32), private: false, offRecord: true,
        });
        const again = await writeConversation(db, {
            projectId: PROJECT, spaceId: SPACE, conversationId: `conv_${'c9'.repeat(12)}`, credential: { kind: 'subject', proof }, keyDigest: op, fingerprint: 'c8'.repeat(32), private: false, offRecord: true,
        });
        const found = await readConversationUnderSession(db, { projectId: PROJECT }, proof, { made: op });
        const keyed = await readConversationUnderApiKey(db, { projectId: PROJECT }, keyProof, { made: op });
        const hers = await readConversationUnderApiKey(db, { projectId: PROJECT, endUser: END_USER }, keyProof, { made: op });
        return first(
            none.credential?.kind === 'subject' && 'made' in none && none.made === null ? undefined : `read ${JSON.stringify(none)} before the creation, where the session holds and nothing is made`,
            written.kind === 'created' ? undefined : `the creation came to ${JSON.stringify(written)}, where it writes the conversation`,
            again.kind === 'operation_taken' ? undefined : `the creation asked again came to ${JSON.stringify(again)}, where the operation is taken`,
            'made' in found && found.made?.offRecord === true ? undefined : `read ${JSON.stringify(found)} after the creation, where its operation's conversation is found`,
            keyed.credential?.kind === 'api_key' && 'made' in keyed && keyed.made === null && hers.credential?.kind === 'api_key' && hers.credential.owner?.kind === 'app_end_user'
                ? undefined : `read ${JSON.stringify([keyed, hers])} under the key, where it holds, nothing of its lineage is made, and the end user is its app's`,
        );
    });
    // A turn of the subject's conversation: its first statement's columns under a session and a key, then its write, which holds the
    // Space's deletion counter as a deletion moves it, its answer's results and released answer beside it; the same turn's operation
    // written again writing nothing. Asked again, the rows its reply showed read again in its first statement, and in clear what its answer
    // rests on, its own write among the writings.
    await run(STEP.turns, async () => {
        const conversationId = `conv_${'d1'.repeat(12)}`;
        await writeConversation(db, {
            projectId: PROJECT, spaceId: SPACE, conversationId, credential: { kind: 'subject', proof }, keyDigest: 'd2'.repeat(32), fingerprint: 'd3'.repeat(32), private: false, offRecord: false,
        });
        const asked = { spaceId: SPACE, conversationId, message: '4d'.repeat(16), keyDigest: 'd5'.repeat(32), thread: true, publish: null, shown: shownRowsColumn };
        const read = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { turn: asked });
        const keyed = await readSearchFactsUnderApiKey(db, { projectId: PROJECT }, keyProof, { turn: asked });
        const turn = read.session === null ? null : read.turn;
        if (turn === null || turn.deletionCounter === null || turn.epoch === null || turn.carried.erasureMark === null) return `read ${JSON.stringify(turn)}, where the turn's columns hold`;
        const [{ incarnation }] = await db.execute(sql`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${PROJECT}`) as unknown as Array<{ incarnation: string }>;
        const [{ version }] = await db.execute(sql`SELECT version FROM core.passages WHERE project_id = ${PROJECT} AND document_id = ${DOCUMENT_ID} AND ordinal = 1`) as unknown as Array<{ version: number }>;
        const shown = [[DOCUMENT_ID, 1, version, 0.5, [], null, [['undecided', 'name', DOCUMENT_ID, null, null, version, '2026-06-30']]]] as const;
        const written = (keyDigest: string, namespace: string, message: string, answered: boolean, on: Executor = db, facts: TurnWrite['facts'] = [], receiptTicket: number | null = null) => writeTurn(on, {
            projectId: PROJECT, clusterId: SPACE, conversationId, actor: { kind: 'subject', subject: SUBJECT, session: proof }, keyDigest, speaker: 'person', reader, replacedIn: [SPACE],
            epoch: turn.epoch!, erasureMark: turn.carried.erasureMark!, deletionCounter: turn.deletionCounter!, stamps: {}, generation: turn.conversation?.generation ?? 0,
            turn: {
                role: 'turn', familyId: message, text: 'A turn the gate wrote.', entries: [], tags: [], erasureKeys: [], pieceKeys: [], namespace,
                maskedBy: 'masker-service-role', dictionary: [Buffer.from(blob(turn.epoch!)).toString('base64url')], values: [], identities: [], fingerprint: 'e1'.repeat(32), shown,
                ...(answered ? {} : { answer: { memory: { offered: false, remembered: [] } } }),
            },
            answer: !answered ? null : {
                role: 'answer', familyId: 'd7'.repeat(16), text: 'An answer the gate wrote.', entries: [], tags: [], erasureKeys: [], pieceKeys: [], answer: { want: 'answer' },
                results: [{
                    handle: `[RESULT_${'dc'.repeat(8)}_1]`, kind: 'number', of: 1, families: [], sealed: Buffer.from(blob(turn.epoch!)).toString('base64url'), writes: ['dc'.repeat(8)],
                    documents: [[DOCUMENT_ID, version]],
                }],
                released: Buffer.from(blob(turn.epoch!)).toString('base64url'),
            },
            agentText: answered, facts, projectIncarnationId: incarnation, registryGeneration: 0, receiptTicket, at: SESSION_AT,
        });
        const made = await written(asked.keyDigest, 'd6'.repeat(8), asked.message, true);
        const again = await written('d8'.repeat(32), 'd9'.repeat(8), asked.message, false);
        const rows = await written('da'.repeat(32), 'db'.repeat(8), '4e'.repeat(16), false);
        // A turn that remembers a fact, in its one statement: the masked ingest's receipt of a memory, its id of the reserved form bound to
        // the turn, the thread's mark keeping it its asker's alone, naming by its id a fact none holds it replaces, read and not bound; taken
        // back once read, so that the queue's steps below read their own jobs.
        const [{ ticket }] = await db.execute(sql`SELECT pg_catalog.nextval('core.receipt_tickets')::text AS ticket`) as unknown as Array<{ ticket: string }>;
        let fact: string | undefined;
        try {
            await db.transaction(async (tx) => {
                const remembered = await written('df'.repeat(32), 'e0'.repeat(8), '4f'.repeat(16), false, tx, [{
                    writing: { speaker: 'person', source: 'said', host: null }, jobId: `job_${'dd'.repeat(16)}`, memoryId: 'd9'.repeat(16), idempotencyKeyDigest: 'dc'.repeat(32),
                    request: { source: { type: 'text' }, publishToSpace: true },
                    sealed: {
                        identities: [], namespace: 'de'.repeat(8), dictionary: [Buffer.from(blob(turn.epoch!)).toString('base64url')], values: [], epoch: turn.epoch!,
                        maskedBy: '{"role":true}', fingerprint: 'f'.repeat(64), redactedLarge: 0,
                    },
                    page: null, item: null, fact: { conversationId, message: '4f'.repeat(16), publishedFrom: 'd8'.repeat(16), unlessMarked: true },
                    replaces: { document: 'e2'.repeat(16), because: 'wrong', version: 1 },
                }], Number(ticket));
                throw new RolledBack(remembered.ok && remembered.replacements['d9'.repeat(16)] === 'unbound' ? undefined
                    : `the turn that remembers came to ${JSON.stringify(remembered)}, where it writes its fact bound to it, the fact it replaces not bound`);
            });
        } catch (error) {
            if (!(error instanceof RolledBack)) throw error;
            fact = error.wrong;
        }
        const after = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { turn: asked });
        const rowsAgain = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { turn: { ...asked, keyDigest: 'da'.repeat(32), message: '4e'.repeat(16), thread: false } });
        const at = SESSION_AT.getTime() + 1_000;
        const inClear = await readAnswerMaterial(db, { reader, scope }, {
            shown: [{ documentId: DOCUMENT_ID, ordinal: 1 }], restsOn: [], namespaces: [], cards: [], identities: [], written: [], results: [], documents: [], versions: [[DOCUMENT_ID, version]], own: ['d6'.repeat(8)],
        }, { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'answer', clear: EXIT_FAMILIES, at });
        // A turn's gesture naming a fact its conversation does not hold: its column read, and none.
        const gestured = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { turn: { ...asked, publish: 'd8'.repeat(16) } });
        // The conversation's masked history, page by page, under its author's session; under the key, none of its namespace's.
        const history = { spaceId: SPACE, conversationId, after: 0, limit: 2, clear: false };
        const pageOf = (read: ConversationRead) => ('facts' in read ? read.history : null);
        const page = pageOf(await readConversationUnderSession(db, { projectId: PROJECT }, proof, { history }));
        const next = pageOf(await readConversationUnderSession(db, { projectId: PROJECT }, proof, { history: { ...history, after: 2 } }));
        const keyedPage = pageOf(await readConversationUnderApiKey(db, { projectId: PROJECT }, keyProof, { history }));
        // The history in clear: its page in the sealed read's first statement, each answer's names beside it; what its messages name read
        // again, its audit line counting the page's messages and naming the history.
        const clearRead = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { history: { ...history, clear: true } });
        const clearKeyed = await readSearchFactsUnderApiKey(db, { projectId: PROJECT }, keyProof, { history: { ...history, clear: true } });
        const clearPage = clearRead.session === null ? null : clearRead.history;
        const named = await readAnswerMaterial(db, { reader, scope }, {
            shown: [], restsOn: [], namespaces: [], cards: [], identities: [], written: [], results: [], documents: [], versions: [[DOCUMENT_ID, version]], own: ['d6'.repeat(8)], served: 2,
        }, { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'history', clear: EXIT_FAMILIES, at });
        const historyLines = await db.execute(sql`SELECT after_state AS counts FROM core.audit_logs
            WHERE action = 'served_in_clear' AND target_collection = 'history' AND target_doc_path = ${`key:${KEY_ID}:history`}`) as unknown as Array<{ counts: string }>;
        return first(
            turn.conversation?.mine === true && turn.ofOperation === null && !turn.messageTaken && turn.thread.length === 0 ? undefined : `read ${JSON.stringify(turn)} before the turn, where its conversation is the subject's and nothing is written`,
            keyed.key !== null && keyed.turn !== null && keyed.turn.conversation?.mine === false ? undefined : `read ${JSON.stringify(keyed)} under the key, where the subject's conversation is none of its`,
            made.ok && made.position === 1 ? undefined : `the turn's write came to ${JSON.stringify(made)}, where it writes the turn and its answer`,
            !again.ok && again.refusal === 'message_taken' ? undefined : `the turn written again under its id came to ${JSON.stringify(again)}, where its id is taken`,
            rows.ok && rows.position === 3 ? undefined : `a turn of rows came to ${JSON.stringify(rows)}, where it writes the turn alone, after the first and its answer`,
            fact,
            after.session !== null && after.turn?.ofOperation?.position === 1 && after.turn.thread.length === 3 && after.turn.ofOperation.fingerprint === 'e1'.repeat(32)
                && JSON.stringify(after.turn.ofOperation.shown) === JSON.stringify(shown) && JSON.stringify(after.turn.ofOperation.answer) === JSON.stringify({ want: 'answer' })
                ? undefined : `read ${JSON.stringify(after?.session === null ? null : after.turn)} after the turn, where its operation, its F, its rows shown, its answer and its thread hold`,
            rowsAgain.session !== null && JSON.stringify(rowsAgain.turn?.ofOperation?.answer) === JSON.stringify({ memory: { offered: false, remembered: [] } })
                ? undefined : `read ${JSON.stringify(rowsAgain.session === null ? null : rowsAgain.turn?.ofOperation)} after a turn of rows, where its own row keeps its memory`,
            after.session !== null && after.turn?.ofOperation?.rows.length === 1 && inClear.passages.size === 1 && inClear.material.writings.some((w) => w.namespace === 'd6'.repeat(8))
                ? undefined : `read ${JSON.stringify([after.session === null ? null : after.turn?.ofOperation?.rows.length, inClear.passages.size, inClear.material.writings.map((w) => w.namespace)])} again, where the row shown and the turn's own write are read`,
            gestured.session !== null && gestured.turn !== null && gestured.turn.publish === null && gestured.turn.ticket !== null ? undefined
                : `read ${JSON.stringify(gestured.session === null ? null : gestured.turn)} for a gesture, where it names no fact of the conversation and takes a ticket`,
            page?.mine === true && page.more && JSON.stringify(page.messages.map((m) => [m.position, m.role])) === '[[1,"turn"],[2,"answer"]]'
                && next?.more === false && JSON.stringify(next.messages.map((m) => m.position)) === '[3]' && keyedPage?.mine === false && keyedPage.messages.length === 0
                ? undefined : `read ${JSON.stringify([page, next, keyedPage])} as its history, where its author reads its pages by place and the key none`,
            clearPage?.mine === true && clearPage.messages[1]?.familyId === 'd7'.repeat(16) && clearPage.messages[1]?.turnNamespace === 'd6'.repeat(8)
                && typeof clearPage.messages[1]?.blob === 'string' && clearKeyed.key !== null && clearKeyed.history?.mine === false
                ? undefined : `read ${JSON.stringify([clearPage, clearKeyed.key === null ? null : clearKeyed.history])} as its history in clear, where its answer's id, its blob and its turn's write are read`,
            named.material.writings.some((w) => w.namespace === 'd6'.repeat(8)) && historyLines.length === 1 && historyLines[0]!.counts.startsWith('rows 2 ')
                ? undefined : `read ${JSON.stringify([named.material.writings.map((w) => w.namespace), historyLines])} for a history, where its turn's write is read and its line counts its messages`,
        );
    });
    // The chat's deletions, as the role (chatDeletions.ts): a conversation of the subject's, its first turn naming an identity, its second of rows;
    // its answer's proposal confirmed: two forgetting nothing, then its own memory, the answer resting on it retired, another's not and an id none
    // holds not found, then asked again; the first turn deleted, its row its tombstone, the identity it named added to the day's batch, and a turn
    // none holds not; the conversation read for its deletion, as its author and under the key, then deleted by an administrator, its line written;
    // the batch put off, then served and let go (identityRetirement.ts).
    await run(STEP.chatDeletions, async () => {
        const conversationId = `conv_${'f1'.repeat(12)}`;
        await writeConversation(db, {
            projectId: PROJECT, spaceId: SPACE, conversationId, credential: { kind: 'subject', proof }, keyDigest: 'f2'.repeat(32), fingerprint: 'f3'.repeat(32), private: false, offRecord: false,
        });
        const asked = { spaceId: SPACE, conversationId, message: '3a'.repeat(16), keyDigest: 'f5'.repeat(32), thread: true, publish: null, shown: shownRowsColumn };
        const read = await readSearchFactsUnderSession(db, { projectId: PROJECT }, proof, { turn: asked });
        const turn = read.session === null ? null : read.turn;
        if (turn === null || turn.deletionCounter === null || turn.epoch === null || turn.carried.erasureMark === null) return `read ${JSON.stringify(turn)}, where the turn's columns hold`;
        const [{ incarnation }] = await db.execute(sql`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${PROJECT}`) as unknown as Array<{ incarnation: string }>;
        const named = `[PERSON_${'f6'.repeat(8)}]`;
        const sealed = Buffer.from(blob(turn.epoch)).toString('base64url');
        const written = (keyDigest: string, namespace: string, message: string, answered: boolean) => writeTurn(db, {
            projectId: PROJECT, clusterId: SPACE, conversationId, actor: { kind: 'subject', subject: SUBJECT, session: proof }, keyDigest, speaker: 'person',
            epoch: turn.epoch!, erasureMark: turn.carried.erasureMark!, deletionCounter: turn.deletionCounter!, stamps: {}, generation: turn.conversation?.generation ?? 0,
            turn: {
                role: 'turn', familyId: message, text: answered ? `A turn the gate wrote of ${named}.` : 'A turn of rows the gate wrote.', entries: [], tags: answered ? [named] : [],
                erasureKeys: [], pieceKeys: [], namespace, maskedBy: 'masker-service-role', dictionary: [sealed], values: [], identities: [], fingerprint: 'f7'.repeat(32), shown: [],
                ...(answered ? {} : { answer: { memory: { offered: false, remembered: [] } } }),
            },
            answer: !answered ? null : {
                role: 'answer', familyId: 'f8'.repeat(16), text: 'An answer the gate wrote.', entries: [], tags: [], erasureKeys: [], pieceKeys: [], answer: { want: 'answer' }, results: [],
                released: sealed,
            },
            agentText: answered, facts: [], projectIncarnationId: incarnation, registryGeneration: 0, receiptTicket: null, at: SESSION_AT,
        });
        const made = await written(asked.keyDigest, 'f9'.repeat(8), asked.message, true);
        const rows = await written('fa'.repeat(32), 'fb'.repeat(8), '3b'.repeat(16), false);
        // Two memories of the Space, the subject's and another's, written by this file's SQL, as the stores' step writes its document.
        const [own, others, none] = [`doc_${'e3'.repeat(16)}`, `doc_${'e4'.repeat(16)}`, `doc_${'e5'.repeat(16)}`];
        await db.transaction(async (tx) => {
            for (const [documentId, owner, source] of [[own, SUBJECT, 'e6'], [others, SECOND_SUBJECT, 'e7']] as const) {
                await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version,
                                     version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark)
                                 VALUES (${PROJECT}, ${SPACE}, ${documentId}, 'subject', ${owner}, ${`mem_${source.repeat(16)}`}, 1, 1, 1, now(), 1, 'person', 'said',
                                         ${'5e'.repeat(32)}, '{1,1,0}')`);
                await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id)
                                 WHERE project_id = ${PROJECT} AND document_id = ${documentId}`);
            }
        });
        // The first turn's answer proposes the three forgotten and rests on its own memory, as an answer shown it: the confirmation retires it and
        // asks the threads' upkeep (deleteSource).
        const proposals = [own, others, none].map((id) => ({ id, text: 'A memory the gate proposed.', forgetBy: 'you' }));
        await db.execute(sql`UPDATE core.conversation_messages SET source_versions = ARRAY[${`${own}:1`}::pg_catalog.text],
                                 answer = ${JSON.stringify({ want: 'answer', memory: { offered: true, remembered: [], forget: proposals } })}::pg_catalog.jsonb
                             WHERE project_id = ${PROJECT} AND conversation_id = ${conversationId} AND position = 2`);
        const confirmed = { projectId: PROJECT, spaceId: SPACE, conversationId, message: asked.message, owner: { kind: 'subject', id: SUBJECT }, administers: false, at: SESSION_AT };
        // Two that forget nothing, no counter moved, read under no lock: another's it may not forget, and an id the answer proposed not.
        const refused = await forgetProposed(db, { ...confirmed, ids: [others] });
        const unproposed = await forgetProposed(db, { ...confirmed, ids: ['e8'.repeat(16)] });
        const forgetting = await forgetProposed(db, { ...confirmed, ids: [own, others, none] });
        const retiredAgain = await forgetProposed(db, { ...confirmed, ids: [own] });
        const [retired] = await db.execute(sql`SELECT text FROM core.conversation_messages WHERE project_id = ${PROJECT} AND conversation_id = ${conversationId} AND position = 2`) as unknown as
            Array<{ text: string }>;
        const deletion = { projectId: PROJECT, spaceId: SPACE, conversationId, at: SESSION_AT, audited: null };
        const message = await deleteMessage(db, { ...deletion, message: asked.message });
        const missing = await deleteMessage(db, { ...deletion, message: '3c'.repeat(16) });
        const mine = await readConversationUnderSession(db, { projectId: PROJECT }, proof, { deletion: { spaceId: SPACE, conversationId } });
        const keyed = await readConversationUnderApiKey(db, { projectId: PROJECT }, keyProof, { deletion: { spaceId: SPACE, conversationId } });
        const conversation = await deleteConversation(db, { ...deletion, audited: { subject: SUBJECT } });
        const lines = await db.execute(sql`SELECT kind FROM core.deletion_audits WHERE project_ref = ${PROJECT} AND kind = 'conversation'`);
        // The batch at its day, which the first of the deletions that fed it set: the document's of a step before, or the turn's.
        const [batch] = await db.execute(sql`SELECT s.retire_due_at AS due, ARRAY(SELECT r.identity_id FROM core.retiring_identities r WHERE r.project_id = s.project_id
            ORDER BY r.identity_id) AS ids FROM core.identity_steps s WHERE s.project_id = ${PROJECT}`) as unknown as Array<{ due: Date | null; ids: string[] }>;
        const day = (n: number) => new Date(new Date(batch?.due ?? SESSION_AT).getTime() + (n - 1) * RETIREMENT_PERIOD_MS);
        const due = await owedRetirement(db, '', day(1));
        await putOffRetirement(db, PROJECT, day(3));
        const putOff = await owedRetirement(db, '', day(1));
        const again = await owedRetirement(db, '', day(4));
        const served = again === null ? null : await retireBatch(db, { ...GATE_MASKER, erasureHandles: async () => ({ identities: [] }) }, again, day(4), new AbortController().signal);
        const after = await owedRetirement(db, '', day(10));
        return first(
            made.ok && made.position === 1 && rows.ok && rows.position === 3 ? undefined : `the turns came to ${JSON.stringify([made, rows])}, where they write the thread`,
            JSON.stringify(forgetting) === JSON.stringify({ found: 'answer', forgetting: { forgotten: [own], notForgotten: [{ id: others, why: 'not_permitted' }, { id: none, why: 'not_found' }] } })
                && retired?.text === RETIRED_NOTES.deleted && retiredAgain.found === 'answer_retired'
                ? undefined : `the confirmation came to ${JSON.stringify([forgetting, retired, retiredAgain])}, where it forgets its own memory alone, retires the answer resting on it and is then retired`,
            JSON.stringify([refused, unproposed]) === JSON.stringify([{ found: 'answer', forgetting: { forgotten: [], notForgotten: [{ id: others, why: 'not_permitted' }] } },
                { found: 'answer', forgetting: { forgotten: [], notForgotten: [{ id: 'e8'.repeat(16), why: 'not_proposed' }] } }])
                ? undefined : `the confirmations that forget nothing came to ${JSON.stringify([refused, unproposed])}`,
            message.deleted && !missing.deleted ? undefined : `the turns' deletions came to ${JSON.stringify([message, missing])}, where the first is taken and none is not there`,
            'facts' in mine && mine.deletion?.mine === true && 'facts' in keyed && keyed.deletion?.mine !== true
                ? undefined : `read ${JSON.stringify([mine, keyed])} for the deletion, where its author's is and the key's not`,
            conversation.deleted && lines.length === 1 ? undefined : `the conversation's deletion came to ${JSON.stringify([conversation, lines])}, where it is taken and its line written`,
            due?.projectId === PROJECT && batch?.ids.includes('f6'.repeat(8)) === true && putOff === null && again?.attempts === 1
                ? undefined : `the day's batch read ${JSON.stringify([batch, due, putOff, again])}, where the identity the turn named waits among it, put off once`,
            served?.retired === 0 && after === null ? undefined : `the batch came to ${JSON.stringify([served, after])}, where it is let go`,
        );
    });
    // The Spaces' list in its three forms: the credential, the project's facts and the candidates, the fixture's Space with its name.
    await run(STEP.spaces, async () => {
        const named = (spaces: readonly NamedCandidate[]) => spaces.some((c) => c.facts.spaceId === SPACE && c.facts.live && (c.name ?? '').length >= 3);
        const under = await readSpacesUnderSession(db, { projectId: PROJECT }, proof);
        const keyed = await readSpacesUnderApiKey(db, { projectId: PROJECT }, keyProof);
        // The catalog's list (typeRoutes.ts, listTypes): its first page and one after a version, under either credential.
        const typed = await readSpacesUnderSession(db, { projectId: PROJECT }, proof, { types: { after: null, rows: 1 } });
        const typedOn = await readSpacesUnderApiKey(db, { projectId: PROJECT }, keyProof, { types: { after: { typeId: `typ_${'0'.repeat(24)}`, version: 1 }, rows: 1 } });
        const child = { tokenHash: bearerSecretHash(EDGE_CHILD), at: SESSION_AT.getTime() + 1_000, audience: 'edge-rest' } as const;
        const edge = await readEdgeSpaces(db, { projectId: PROJECT }, child);
        const bound = await readEdgeSpaces(db, { projectId: PROJECT }, { ...child, tokenHash: bearerSecretHash(EDGE_MOTHER) });
        const hosted = await readEdgeSpaces(db, { projectId: PROJECT }, { ...child, tokenHash: bearerSecretHash(EDGE_TOKEN), audience: 'edge-mcp' });
        return first(
            under.session?.sessionId === sessionId && 'facts' in under && under.facts.project?.subjectIsOwner === true && named(under.spaces)
                ? undefined : `read ${JSON.stringify(under)} under the session, where its project's Space is a candidate with its name`,
            keyed.key?.keyId === KEY_ID && 'facts' in keyed && keyed.facts.subject === null && named(keyed.spaces)
                ? undefined : `read ${JSON.stringify(keyed)} under the key, where its Space is a candidate with its name`,
            edge.credential?.subject === EDGE_SUBJECT && 'facts' in edge && edge.facts.project !== null && edge.spaces.some((c) => c.facts.spaceId === SPACE && c.name !== null)
                ? undefined : `read ${JSON.stringify(edge)} at the edge, where the child is live and its project's Space a candidate with its name`,
            bound.credential === null && bound.bound ? undefined : `read ${JSON.stringify(bound)} for the mother's digest, where it is a bound credential's`,
            hosted.credential?.subject === EDGE_SUBJECT && hosted.credential.clientId !== null && 'facts' in hosted && hosted.hostApp === null
                ? undefined : `read ${JSON.stringify(hosted)} for the MCP host's token, where it holds and its host has no app in the project`,
            'types' in typed && typed.types !== null && 'types' in typedOn && typedOn.types !== null && 'types' in under && under.types === null
                ? undefined : `read the catalog's page ${JSON.stringify([typed, typedOn])}, where each list asked one`,
        );
    });
    await run(STEP.sealedFacts, async () => {
        const facts = await readSealedIngestFacts(db, space, { ...proof, thumbprint: null }, 'e'.repeat(64));
        const paged = await readSealedIngestFacts(db, space, { ...proof, thumbprint: null }, 'e'.repeat(64), NAMED_PAGE);
        const replacing = await readSealedIngestFacts(db, space, { ...proof, thumbprint: null }, 'e'.repeat(64), null, NO_DOCUMENT);
        // A typed write's version, read by its selector where no job names the operation: one the catalog does not hold, none.
        const selected = await readSealedIngestFacts(db, space, { ...proof, thumbprint: null }, 'e'.repeat(64), null, null, { id: `typ_${'0'.repeat(24)}`, version: 1 });
        if (!('facts' in selected) || selected.typed !== null) return `read ${JSON.stringify(selected)} with a selector of no version, where it reads none`;
        // The tags a payload copies, its header's: a holder of each the subject reads in clear, none of a tag no row holds nor of a card.
        const copying = await readSealedIngestFacts(db, space, { ...proof, thumbprint: null }, 'e'.repeat(64), null, null, null, COPIED_TAGS);
        if (!('facts' in copying) || copying.copied?.holders.some(([, holder]) => holder !== null) !== false) return `read ${JSON.stringify(copying)} with tags copied of no row, where none has a holder`;
        return facts.session?.sessionId === sessionId && 'facts' in facts && allFacts(facts.facts) === undefined && facts.job === null
            && 'facts' in paged && paged.documentSession === null && 'facts' in replacing && replacing.candidates?.length === 0
            ? undefined : `read ${JSON.stringify(facts)} under the session, where the session's facts and no job are, and no document's session for a page of none`;
    });
    await run(STEP.sealedFactsUnderKey, async () => {
        const facts = await readSealedIngestFactsUnderApiKey(db, space, keyProof, 'e'.repeat(64));
        const paged = await readSealedIngestFactsUnderApiKey(db, space, keyProof, 'e'.repeat(64), NAMED_PAGE, END_USER);
        const unminted = await readSealedIngestFactsUnderApiKey(db, space, keyProof, 'e'.repeat(64), NAMED_PAGE, UNMINTED_END_USER);
        const replacing = await readSealedIngestFactsUnderApiKey(db, space, keyProof, 'e'.repeat(64), null, undefined, NO_DOCUMENT);
        const another = await readSealedIngestFactsUnderApiKey(db, space, { ...keyProof, thumbprint: NEXT_KEY.thumbprint }, 'e'.repeat(64));
        const selected = await readSealedIngestFactsUnderApiKey(db, space, keyProof, 'e'.repeat(64), null, undefined, null, { id: `typ_${'0'.repeat(24)}`, version: 1 });
        const copying = await readSealedIngestFactsUnderApiKey(db, space, keyProof, 'e'.repeat(64), null, undefined, null, null, COPIED_TAGS);
        return first(
            copying.key !== null && copying.copied?.holders.length === COPIED_TAGS.length ? undefined : `read ${JSON.stringify(copying)} with tags copied under the key, where each is answered`,
            selected.key !== null && selected.typed === null ? undefined : `read ${JSON.stringify(selected)} with a selector of no version, where it reads none`,
            facts.key?.keyId === KEY_ID && 'facts' in facts && facts.clientKey.thumbprint === KEY_THUMBPRINT && facts.facts.cluster !== null
                && !facts.facts.subjectIsClusterMember && facts.job === null
                ? undefined : `read ${JSON.stringify(facts)} under the key, where the key, its client's key, the Space's facts and no job are`,
            another.key === null && another.reason === 'client_proof_invalid' ? undefined : `read ${JSON.stringify(another)} under another client's key, where it says so`,
            paged.key !== null && paged.documentSession === null && paged.owner?.id === `${paged.key.appId}/${END_USER}`
                ? undefined : `read ${JSON.stringify(paged)} with a page named, where no document of it is held and the end user's namespace is composed from her row`,
            replacing.key !== null && replacing.candidates?.length === 0 ? undefined : `read ${JSON.stringify(replacing)} naming a memory none holds, where it reads no candidate`,
            unminted.key !== null && unminted.owner === null && facts.key !== null && facts.owner?.kind === 'app'
                ? undefined : `read ${JSON.stringify(unminted)} for an end user no row holds, where it says so`,
        );
    });
    await run(STEP.sessionLogout, async () => first(
        (await sessions.revoke(proof)).revoked ? undefined : 'the logout found no live session',
        await sessions.resolve(proof) === 'no_live_session' ? undefined : 'the session is still live after its logout',
    ));
    await run(STEP.sessionRevokeSubject, async () => {
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(`${BEARER.slice(0, -1)}z`), createdAt: SESSION_AT,
            expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) }));
        if (!await sessions.holdsKey(SUBJECT, SESSION_KEY.thumbprint)) throw new Error('a row of the subject holds the key the closure would be refused for, before the provider is asked');
        const revoked = await sessions.forSubject(SUBJECT, 'revoke', async (tx) => {
            if (!await tx.holdsKey(SESSION_KEY.thumbprint)) throw new Error('a row of the subject holds the key the closure would be refused for');
            return tx.revokeAll(proof.at);
        });
        return revoked === 1 ? undefined : `revoked ${revoked} session(s), where one is not revoked`;
    });
    await run(STEP.sessionBar, async () => {
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(`${BEARER.slice(0, -1)}w`), createdAt: SESSION_AT,
            expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) }));
        const barred = await sessions.forSubject(SUBJECT, 'revoke', async (tx) => [await tx.bar(proof.at), await tx.revokeAll(proof.at)] as const);
        const minted = await sessions.forSubject(SUBJECT, 'mint', async (tx) => (await tx.barred() ? null : tx.insert({
            use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(`${BEARER.slice(0, -1)}v`), createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) })));
        return barred[0] && barred[1] === 1 && minted === null
            ? undefined : `barred ${JSON.stringify(barred)} and then minted ${JSON.stringify(minted)}, where the barrier is new, one session is revoked and none is minted`;
    });
    await run(STEP.sessionReadmit, async () => first(
        await sessions.readmit(SUBJECT) ? undefined : 'the readmission found no barrier',
        await sessions.readmit(SUBJECT) ? 'a second readmission found a barrier' : undefined,
    ));
    // The ingest's queue: every statement of its repository, each run as the role.
    const incarnation = async (): Promise<string> => {
        const [row] = await db.execute<{ incarnation_id: string }>(sql`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`);
        return row.incarnation_id;
    };
    // The receipt's ticket a door's first statement takes, taken here as the role, in the order of the writes.
    const ticket = async (): Promise<number> => Number((await db.execute<{ t: string }>(sql`SELECT pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass)::text AS t`))[0]?.t);
    // The project's erasure mark as a door's first statement reads it, which the erasures of the steps before moved: a page masked under it.
    const markNow = async (): Promise<number> => Number((await db.execute<{ mark: string }>(sql`SELECT m.mark::text AS mark FROM core.erasure_marks m WHERE m.project_id = ${PROJECT}`))[0]?.mark);
    // The job of the operation `n`, under the id `jobId` when it is new.
    const masked = (n: number) => ({
        identities: [{ id: n.toString(16).padStart(16, '0'), class: 'name' as const, type: 'PERSON' as const, commitment: `${n.toString(16).padStart(16, '0')}${'c'.repeat(48)}` }],
        namespace: n.toString(16).padStart(16, 'a'), dictionary: [Buffer.from(blob(0)).toString('base64url')], values: [{ id: n.toString(16).padStart(16, '0'), blob: Buffer.from(blob(0)).toString('base64url') }], epoch: 0,
        maskedBy: '{"role":true}', fingerprint: 'f'.repeat(64), redactedLarge: 0,
    });
    type Source = {
        readonly page?: { readonly pageNumber?: number; readonly version: { readonly id: string; readonly pages: string } | null; readonly closes?: string };
        readonly item?: { readonly source: string; readonly externalId: string };
    };
    const enqueued = async (n: number, jobId: string, source: Source) => enqueueMaskedIngest(db, { writing: { speaker: 'person', source: 'document', host: null },
        jobId, projectId: PROJECT, clusterId: SPACE, memoryId: n.toString(16).padStart(32, '0'), actor: { kind: 'subject', subject: SUBJECT, logoutOrder: 0 },
        idempotencyKeyDigest: n.toString(16).padStart(64, '0'), projectIncarnationId: await incarnation(), request: { source: { type: 'text' } }, sealed: masked(n), at: QUEUE_AT,
        page: source.page === undefined ? null : { sourceDoc: PAGE.sourceDoc, pageNumber: PAGE.pageNumber, ...source.page },
        item: source.item ?? null, erasureMark: await markNow(), registryGeneration: 0, receiptTicket: await ticket(),
    });
    const queued = async (n: number, jobId = JOB(n), source: Source = {}) => {
        const job = await enqueued(n, jobId, source);
        if (!job.ok) throw new Error(`the job's statement refused: ${job.refusal}`);
        return job.named;
    };
    // What a worker claims: a write's page is held for its version's stages, never claimed, and a write of no source -- a version of
    // its memory's document of one page -- completes its version at once, enqueuing its first stage, the job the queue's statements
    // below run on.
    const claimedOne = async (at: Date, lease: Date, firstStages = false): Promise<ClaimedStageJob | string> => {
        const claimed = (await claimIngestJobsCounting(db, at, 1, lease, '', firstStages)).jobs;
        return claimed.length === 1 ? claimed[0] : `claimed ${claimed.length} job(s), where one waits`;
    };
    // The stage the first step claims and finishes, which the read under a session reads after it.
    let finishedStage = '';
    await run(STEP.queueClaim, async () => {
        // An ingest admitted before a kill of its subject -- the host's, whose epoch the authorization server's step raised -- writes nothing.
        const ended = await enqueueMaskedIngest(db, { writing: { speaker: 'person', source: 'document', host: null },
            jobId: JOB(0x1ff), projectId: PROJECT, clusterId: SPACE, memoryId: (0x1ff).toString(16).padStart(32, '0'), actor: { kind: 'subject', subject: HOST_SUBJECT, logoutOrder: 0 },
            idempotencyKeyDigest: (0x1ff).toString(16).padStart(64, '0'), projectIncarnationId: await incarnation(), request: { source: { type: 'text' } }, sealed: masked(0x1ff), at: QUEUE_AT,
            page: null, item: null, erasureMark: 0, registryGeneration: 0, receiptTicket: await ticket(),
        });
        if (ended.ok || ended.refusal !== 'begun_before_kill') return `an ingest admitted before its subject's kill answered ${JSON.stringify(ended)}, where it writes nothing`;
        await queued(1);
        // The operation asked again, under another id: the job it named the first time, and no other.
        const again = await queued(1, JOB(0x101));
        if (again.jobId !== JOB(1) || again.enqueued) return `the operation asked again enqueued ${again.jobId}, where it names ${JOB(1)}`;
        // Claimed as a worker claims while later stages hold every place the masker declared: first stages alone, as this one is.
        const first = await claimedOne(QUEUE_AT, later(60_000), true);
        if (typeof first === 'string') return first;
        if (first.jobId === JOB(1)) return 'the claim took the write\'s held page, where it takes its version\'s first stage';
        finishedStage = first.jobId;
        if (!await holdsIngestJob(db, first)) return 'the claim\'s lease does not hold its job';
        if (await retryIngestJob(db, first, waitOf(QUEUE_AT, 1)) !== 'queued') return 'the job was not put back';
        const second = await claimedOne(later(1), later(60_000));
        if (typeof second === 'string') return second;
        if ((await releaseIngestJobs(db, [second], later(2))).size !== 1) return 'the job was not handed back';
        const third = await claimedOne(later(2), later(60_000));
        if (typeof third === 'string') return third;
        if (await deferIngestJob(db, third, waitOf(later(2), 1)) !== 'queued') return 'the job was not deferred';
        const fourth = await claimedOne(later(3), later(60_000));
        if (typeof fourth === 'string') return fourth;
        if (fourth.attempt !== 2 || fourth.deferrals !== 1) return `the claim after the deferral is attempt ${fourth.attempt}, ${fourth.deferrals} deferral(s), where it is attempt 2, one deferral`;
        // A busy masker's deferral: its attempt not counted, its busy deferral counted among its deferrals (ingestJobs.ts, deferBusyIngestJob).
        if (await deferBusyIngestJob(db, fourth, waitOf(later(3), 1)) !== 'queued') return 'the job was not deferred for a busy masker';
        const fifth = await claimedOne(later(4), later(60_000));
        if (typeof fifth === 'string') return fifth;
        if (fifth.attempt !== 2 || fifth.deferrals !== 2 || fifth.busyDeferrals !== 1) {
            return `the claim after the busy deferral is attempt ${fifth.attempt}, ${fifth.deferrals} deferral(s), ${fifth.busyDeferrals} busy, where it is attempt 2, two deferrals, one busy`;
        }
        return await finishIngestJob(db, fifth, { state: 'abandoned', outcome: { reason: 'project_gone' } }, later(5)) ? undefined : 'the job was not finished';
    });
    await run(STEP.queueReadUnderSession, async () => {
        // A session of the subject's own, live, for the read: the run's first one was logged out above.
        const reading = { tokenHash: bearerSecretHash(`${BEARER.slice(0, -1)}u`), at: SESSION_AT.getTime() + 1_000, thumbprint: null };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: reading.tokenHash, createdAt: SESSION_AT,
            expiresAt: new Date(SESSION_AT.getTime() + 3_600_000) }));
        const read = await readIngestJobUnderSession(db, { projectId: PROJECT, jobId: finishedStage }, reading);
        const staged = await readIngestJobUnderSession(db, { projectId: PROJECT, jobId: finishedStage, laterStages: true }, reading);
        const held = await readIngestJobUnderSession(db, { projectId: PROJECT, jobId: JOB(1) }, reading);
        const none = await readIngestJobUnderSession(db, { projectId: PROJECT, jobId: JOB(0x7f) }, reading);
        return first(
            read.session?.subject === SUBJECT && 'job' in read && read.job?.state === 'abandoned'
                && JSON.stringify(read.job.outcome) === JSON.stringify({ reason: 'project_gone' })
                ? undefined : `read ${JSON.stringify(read)}, where the first stage the operation 1 enqueued finished abandoned`,
            'job' in read && read.job?.laterStages === null && 'job' in staged && staged.job?.laterStages?.length === 0 ? undefined
                : `read ${JSON.stringify([read, staged])}, where the later stages are told where they are asked for alone, and none has begun`,
            'job' in held && held.job?.state === 'queued' ? undefined : `read ${JSON.stringify(held)}, where the operation 1's held page reads queued`,
            none.session?.subject === SUBJECT && 'job' in none && none.job === null ? undefined : `read ${JSON.stringify(none)} for a job no row holds`,
        );
    });
    await run(STEP.queueSucceed, async () => {
        await queued(2);
        const job = await claimedOne(QUEUE_AT, later(60_000));
        if (typeof job === 'string') return job;
        // Written in a transaction, under its lease and its project's live incarnation, as a stage's fence writes it (documentStages.ts, runStage).
        await db.transaction((tx) => succeedInTransaction(tx, job, { written: 0 }, later(4)));
        const [row] = await db.execute<{ state: string }>(sql`SELECT state FROM core.ingest_jobs WHERE job_id = ${job.jobId}`);
        return row?.state === 'succeeded' ? undefined : `the job is ${row?.state}, where its success was written`;
    });
    await run(STEP.queueRecover, async () => {
        await queued(3);
        const job = await claimedOne(QUEUE_AT, later(10));
        if (typeof job === 'string') return job;
        const due = await nextIngestJobDue(db, QUEUE_AT);
        const recovered = await recoverIngestJobStages(db, later(10), 10);
        const swept = await sweepIngestJobs(db, later(60_000), 10);
        return first(
            due.queued === null && due.leaseEnd?.getTime() === later(10).getTime() ? undefined
                : `what falls due next is ${JSON.stringify(due)}, where the lease ends at ${later(10).toISOString()}`,
            recovered.requeued === 1 && recovered.failed === 0 ? undefined : `recovered ${JSON.stringify(recovered)}, where one job is put back`,
            swept === 2 ? undefined : `swept ${swept} job(s), where two have finished`,
        );
    });
    // The audit's sweep: a line the role writes past its life, and a release's line it writes as a release's statement does, then past its
    // term, deleted; the lines the administration's steps wrote, within their year, and the policy's changes, kept.
    await run(STEP.auditSweep, async () => {
        const lines = async () => Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM core.audit_logs WHERE project_id = ${PROJECT}`))[0]?.n);
        await db.execute(sql`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, occurred_at, expires_at)
            VALUES (${PROJECT}, 'subject', ${SUBJECT}, 'project_updated', 'projects', 'projects:swept', pg_catalog.now() - interval '400 days', pg_catalog.now() - interval '35 days')`);
        const [release] = await db.execute<{ id: string }>(sql`WITH line AS (${releaseAudited({ project: { id: PROJECT, incarnation: await incarnation() },
            actor: { kind: 'subject', id: SUBJECT }, releasedTo: 'session:swept:answer', tags: ['[PERSON_0123456789abcdef]'], destination: 'test-destination', retentionDays: 30 })})
            SELECT id FROM line`);
        await db.execute(sql`UPDATE core.release_audits SET occurred_at = occurred_at - interval '400 days', expires_at = expires_at - interval '400 days' WHERE id = ${release?.id ?? null}`);
        const before = await lines();
        const swept = await sweepAuditLogs(db, 10);
        const again = await sweepAuditLogs(db, 10);
        const policy = Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM core.audit_logs WHERE project_id = ${PROJECT} AND expires_at = 'infinity'::pg_catalog.timestamptz`))[0]?.n);
        const releases = Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM core.release_audits WHERE id = ${release?.id ?? null}`))[0]?.n);
        return first(
            release !== undefined ? undefined : 'no release\'s line written',
            swept === 2 && again === 0 ? undefined : `swept ${swept}, then ${again}, where a line and a release's line are past their life`,
            (await lines()) === before - 1 && policy >= 4 && releases === 0 ? undefined
                : `kept ${await lines()} of ${before}, ${policy} of the policy's and the release's line ${releases} time(s), where the lines past their life alone go`,
        );
    });
    // The sign-ins' sweep: a row of each table the role writes a day past its end, deleted in lots, what names a row before it; the rows the
    // steps before wrote, none of them past its end at the sweep's instant, kept.
    await run(STEP.signInSweep, async () => {
        const ends = new Date(SESSION_AT.getTime() - 86_400_000);
        const starts = new Date(ends.getTime() - 60_000);
        const life = { createdAt: starts, expiresAt: ends };
        const { clientName, ...asked } = HOST_CLIENT;
        const { redirectUri, codeChallenge, ...granted } = { ...asked, subject: HOST_SUBJECT };
        const rows = async () => Number((await db.execute<{ n: number }>(sql`SELECT ((SELECT count(*) FROM core.oauth_authorizations) + (SELECT count(*) FROM core.oauth_codes)
            + (SELECT count(*) FROM core.oauth_refresh_tokens) + (SELECT count(*) FROM core.oauth_refresh_families) + (SELECT count(*) FROM core.authentication_sessions))::int AS n`))[0]?.n);
        const before = await rows();
        await db.insert(oauthAuthorizations).values({ ...asked, clientName, ...life, stateHash: hostSecret('state-past'), providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43),
            logoutOrder: 0 });
        const [family] = await db.insert(oauthRefreshFamilies).values({ ...granted, ...life, renewedAt: starts }).returning({ id: oauthRefreshFamilies.refreshFamilyId });
        const code = { ...granted, ...life, redirectUri, codeChallenge, logoutOrder: 0 };
        await db.insert(oauthCodes).values([{ ...code, codeHash: hostSecret('code-past') }, { ...code, codeHash: hostSecret('code-redeemed'), consumedAt: starts, refreshFamilyId: family.id }]);
        await db.insert(oauthRefreshTokens).values({ refreshTokenHash: hostSecret('refresh-past'), refreshFamilyId: family.id, createdAt: starts });
        const mother = await sessions.forSubject(HOST_SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: hostSecret('session-past'), ...life }));
        const unbound = { ...life, subject: HOST_SUBJECT, profile: 'unbound', sessionUse: 'data' };
        await db.insert(authenticationSessions).values([
            { ...unbound, tokenHash: hostSecret('child-past'), audience: 'edge-rest', parentSessionId: mother },
            { ...unbound, tokenHash: hostSecret('credential-past'), audience: 'edge-mcp', refreshFamilyId: family.id },
        ]);
        const readers = { requestMs: REQUEST_LIFE_MS, longestMs: LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS, clocksMs: INGEST_JOB_LEASE_MARGIN_MS };
        const lots: number[] = [];
        while (lots.at(-1) !== 0) lots.push(await sweepSignIns(db, SESSION_AT.getTime(), readers, INGEST_QUEUE_BATCH));
        const left = await rows();
        return first(
            lots.join() === '5,2,0' ? undefined : `the lots took ${lots.join()}, where a flow, a code, a token, a child and a credential go first, then the family and the mother`,
            left === before ? undefined : `${left} rows of the sign-ins are left, where the steps before wrote ${before}`,
        );
    });
    // The accounts' sweep: an account the role writes and no row names, deleted; those the steps before wrote, each named, kept.
    await run(STEP.accountSweep, async () => {
        const accounts = async () => Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM core.users`))[0]?.n);
        const before = await accounts();
        await db.execute(sql`INSERT INTO core.users (subject) VALUES ('nobody-service-role')`);
        const swept = await sweepAccounts(db, '', INGEST_QUEUE_BATCH);
        const left = await accounts();
        return first(
            swept.next === '' && !swept.held ? undefined : `the lot came to ${JSON.stringify(swept)}, where the table is free and shorter than a lot`,
            before > 1 && left === before ? undefined : `${left} accounts are left, where the steps before wrote ${before}`,
        );
    });
    // The key's write: its job enqueued off its row -- and none with a thumbprint not its own --, the job read under it, and the
    // commit's facts of the key, the key's row locked last.
    await run(STEP.queueUnderApiKey, async () => {
        const projectIncarnationId = await incarnation();
        const keyJob = async (n: number, proof: typeof keyProof, replaces: Replaces | null = null) => enqueueMaskedIngest(db, { writing: { speaker: 'agent', source: 'document', host: null },
            jobId: JOB(n), projectId: PROJECT, clusterId: SPACE, memoryId: n.toString(16).padStart(32, '0'),
            actor: { kind: 'api_key', proof, appId: APP, owner: { kind: 'app', id: APP } }, idempotencyKeyDigest: n.toString(16).padStart(64, '0'),
            projectIncarnationId, request: { source: { type: 'text' } }, sealed: masked(n), at: QUEUE_AT, erasureMark: await markNow(), registryGeneration: 0, receiptTicket: await ticket(),
            replaces, reader: delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: [SPACE], readSpaceIds: [], readClear: 'forbidden' }),
        });
        const enqueuedJob = await keyJob(0x4b, keyProof);
        const enqueued = enqueuedJob.ok ? enqueuedJob.named : null;
        // A write naming a memory it replaces, read under the key's reader in the Spaces a gate admits, here none: not bound.
        const replacingJob = await keyJob(0x4d, keyProof, { document: `doc_${'0'.repeat(32)}`, because: 'changed' });
        const replacing = replacingJob.ok ? replacingJob.named.replacement : replacingJob;
        // The key read again by its digest, the thumbprint compared once by the first statement: at its end, nothing is written.
        const endedJob = await keyJob(0x4c, { ...keyProof, at: SESSION_AT.getTime() + 3_600_000 });
        const ended = endedJob.ok ? endedJob.named : endedJob.refusal === 'no_live_key' ? null : endedJob;
        const read = await readIngestJobUnderApiKey(db, { projectId: PROJECT, jobId: JOB(0x4b) }, keyProof);
        const staged = await readIngestJobUnderApiKey(db, { projectId: PROJECT, jobId: JOB(0x4b), laterStages: true }, keyProof);
        return first(
            enqueued?.jobId === JOB(0x4b) && enqueued.enqueued ? undefined : `enqueued ${JSON.stringify(enqueued)} under the key, where it is ${JOB(0x4b)}`,
            ended === null ? undefined : `enqueued ${JSON.stringify(ended)} at the key's end, where nothing is written`,
            'job' in read && read.key.keyId === KEY_ID && read.job?.jobId === JOB(0x4b) ? undefined : `read ${JSON.stringify(read)}, where the key reads its job`,
            'job' in staged && staged.job?.laterStages?.length === 0 ? undefined : `read ${JSON.stringify(staged)} with the later stages asked for, where none has begun`,
            replacing === 'unbound' ? undefined : `answered ${JSON.stringify(replacing)} of a memory none holds, where it is not bound`,
        );
    });
    // The receipt: a page of a new version received, writing the document's row, the version's receipt and the page's count; the same
    // page of the version again, under another key, its receipt read and its page's count written again; a page of another list at 0; a
    // page sent alone refused while the version is open, GB005, and admitted naming it closed, a version of its own, its set merged from the
    // newest receipt's and the closed one's receipt completed; a connector item's two writes, its document's versions; each held page
    // carrying its version and its order (core.documents, core.document_receipts, core.received_pages).
    await run(STEP.versionOrder, async () => {
        const id = 'b'.repeat(32);
        await queued(0x201, JOB(0x201), { page: { version: { id, pages: '1-2' } } });
        await queued(0x202, JOB(0x202), { page: { version: { id, pages: '1-2' } } });
        await queued(0x203, JOB(0x203), { page: { pageNumber: 2, version: { id, pages: '2' } } });
        const open = await enqueued(0x204, JOB(0x204), { page: { version: null } });
        await queued(0x205, JOB(0x205), { page: { version: null, closes: id } });
        await queued(0x206, JOB(0x206), { item: { source: 'drive', externalId: 'TEST-item' } });
        await queued(0x207, JOB(0x207), { item: { source: 'drive', externalId: 'TEST-item' } });
        const orders = await db.execute<{ version_order: number | null; receipt_ticket: string | null }>(sql`SELECT version_order, receipt_ticket::text FROM core.ingest_jobs
            WHERE job_id IN (${JOB(0x201)}, ${JOB(0x202)}, ${JOB(0x203)}, ${JOB(0x205)}, ${JOB(0x206)}, ${JOB(0x207)}) ORDER BY job_id`);
        const ascending = (rows: ReadonlyArray<{ readonly receipt_ticket: string | null }>) => rows.every((row, i) => i === 0 || Number(row.receipt_ticket) > Number(rows[i - 1]!.receipt_ticket));
        const receipts = await db.execute<{ version: number; pages: string; complete: boolean }>(sql`SELECT r.version, r.pages, r.complete FROM core.document_receipts r
            JOIN core.documents d USING (project_id, document_id) WHERE d.project_id = ${PROJECT} AND d.source_doc = ${PAGE.sourceDoc} ORDER BY r.version`);
        return first(
            // The document is the one the stores' step wrote at its version 1 (STEP.storeReads, SOURCE_DOC), a row of no receipt: the versions
            // received here are its 2 and 3; each job carries its receipt's ticket, in the order of the writes.
            JSON.stringify(orders.map((row) => row.version_order)) === '[2,2,0,3,1,2]' && ascending(orders) ? undefined
                : `the jobs carry the orders ${JSON.stringify(orders)}, where the version's two are 2, the other list's 0, the page alone's 3, the item's 1 and 2, each ticket past the one before`,
            JSON.stringify(receipts.map((row) => [row.version, row.pages, row.complete])) === '[[2,"1-2",true],[3,"1-2",true]]' ? undefined
                : `the document's receipts are ${JSON.stringify(receipts)}, where the version is 2 of '1-2', closed by the page alone, version 3 of its set`,
            !open.ok && open.refusal === 'version_open' && open.openVersion === id ? undefined : `a page sent alone during the open version came to ${JSON.stringify(open)}, where it is refused`,
        );
    });
    // A memory written again under its id: two writes of no source under one memory id, the id's row written and moved on
    // (core.memory_ids), each job carrying its version of the memory's document; a page under it refused, GB008, nothing of it written.
    await run(STEP.memoryOrder, async () => {
        const M = 0x301;
        const incarnationId = await incarnation();
        const under = async (n: number, source: Source) => enqueueMaskedIngest(db, { writing: { speaker: 'person', source: 'document', host: null },
            jobId: JOB(n), projectId: PROJECT, clusterId: SPACE, memoryId: M.toString(16).padStart(32, '0'), actor: { kind: 'subject', subject: SUBJECT, logoutOrder: 0 },
            idempotencyKeyDigest: n.toString(16).padStart(64, '0'), projectIncarnationId: incarnationId, request: { source: { type: 'text' } }, sealed: masked(n), at: QUEUE_AT,
            page: source.page === undefined ? null : { sourceDoc: PAGE.sourceDoc, pageNumber: PAGE.pageNumber, ...source.page }, item: source.item ?? null, erasureMark: await markNow(), registryGeneration: 0,
            receiptTicket: await ticket(),
        });
        const written = [await under(0x301, {}), await under(0x302, {})];
        const refused = await under(0x303, { page: { pageNumber: 3, version: null } });
        const orders = await db.execute<{ version_order: number | null; receipt_ticket: string | null }>(sql`SELECT version_order, receipt_ticket::text FROM core.ingest_jobs
            WHERE job_id IN (${JOB(0x301)}, ${JOB(0x302)}) ORDER BY job_id`);
        return first(
            written.every((w) => w.ok) ? undefined : `the two writes of no source came to ${JSON.stringify(written)}, where both are admitted`,
            JSON.stringify(orders.map((row) => row.version_order)) === '[1,2]' && Number(orders[1]?.receipt_ticket) > Number(orders[0]?.receipt_ticket) ? undefined
                : `the jobs carry the orders ${JSON.stringify(orders)}, where the memory's two writes are its document's versions 1 and 2, the second received after the first`,
            !refused.ok && refused.refusal === 'memory_id_taken' ? undefined : `a page under the memory's id came to ${JSON.stringify(refused)}, where it is refused`,
        );
    });
    // THE STAGES' WRITER: a document of the subject taken through the stages of five versions by the writer's own functions
    // (services/core/src/repositories/documentStages.ts), as the worker runs them, what the stages' modules would generate and mask
    // written by this file, so that the run asks no model and no masker; an erasure's commit is the project's mark moved by this file's
    // SQL, so that a page masked before an erasure is one whatever the erasure's step came to.
    /** The project's erasure mark, as a stage reads it, in the row its project was made with. */
    const stageMark = async (): Promise<number> => {
        const [{ mark }] = await db.execute<{ mark: string }>(sql`SELECT m.mark::text AS mark FROM core.erasure_marks m WHERE m.project_id = ${PROJECT}`);
        return Number(mark);
    };
    /** An erasure committed: the project's mark moved by one. */
    const erasureCommitted = async (): Promise<void> => {
        await db.execute(sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${PROJECT}`);
    };
    /** The tag of the person the write `n` names, the identity its sealed material proposes (masked). */
    const personOf = (n: number) => `[PERSON_${masked(n).identities[0]!.id}]`;
    /** The page a write brings, as its masked text cuts into passages: a sentence that names its person, or, for 0x603, a table of two lines. */
    const tableWrites: ReadonlySet<number> = new Set([0x603]);
    const pageOf = (n: number): { readonly text: string; readonly cells: ReadonlyArray<readonly string[]> } => (tableWrites.has(n)
        ? { text: `${personOf(n)} | 900\n${personOf(n)} | 1800`, cells: [[personOf(n), '900'], [personOf(n), '1800']] }
        : { text: `${personOf(n)} leased the flat.`, cells: [] });
    /** A page of the stages' document received by the route's statement: the operation `n` at the minute `minute`, masked under `mark`. */
    const received = async (n: number, minute: number, mark: number,
        page: { readonly pageNumber: number; readonly version: { readonly id: string; readonly pages: string } | null; readonly follows?: boolean }, publish = false): Promise<void> => {
        const named = await enqueueMaskedIngest(db, { writing: { speaker: 'person', source: 'document', host: null },
            jobId: JOB(n), projectId: PROJECT, clusterId: SPACE, memoryId: n.toString(16).padStart(32, '0'), actor: { kind: 'subject', subject: SUBJECT, logoutOrder: 0 },
            idempotencyKeyDigest: n.toString(16).padStart(64, '0'), projectIncarnationId: await incarnation(),
            request: { source: { type: 'text' }, ...(publish ? { publishToSpace: true } : {}) }, sealed: masked(n), at: stageAt(minute),
            page: { sourceDoc: STAGE_SOURCE, ...page }, item: null, erasureMark: mark, registryGeneration: 0, receiptTicket: await ticket(),
        });
        if (!named.ok) throw new Error(`the receipt of the operation ${n.toString(16)} came to ${named.refusal}`);
    };
    /** The document of the stages' steps, by its source: the core's id the receipt minted. */
    const stageDocument = async (): Promise<string | undefined> => (await db.execute<{ document_id: string }>(sql`SELECT document_id FROM core.documents
        WHERE project_id = ${PROJECT} AND source_doc = ${STAGE_SOURCE}`))[0]?.document_id;
    /** The stage jobs a claim at `at` takes, the queue's claim of a stage (ingestJobs.ts), each by its id: those, and none other, or why not. */
    const claimedStages = async (at: Date, jobIds: readonly string[]): Promise<StageJob[] | string> => {
        const claimed = (await claimIngestJobsCounting(db, at, jobIds.length, stageAt(600))).jobs;
        const got = claimed.map((job) => job.jobId).sort();
        if (JSON.stringify(got) !== JSON.stringify([...jobIds].sort()) || claimed.some((job) => job.kind !== 'stage')) {
            return `claimed ${JSON.stringify(got)} at ${at.toISOString()}, where the stages ${JSON.stringify(jobIds)} wait`;
        }
        return jobIds.map((jobId) => stagedJob(claimed.find((job) => job.jobId === jobId) as ClaimedStageJob, TEST_CHANGE_OWNERS));
    };
    /** Jobs' ends, each its id, its state and its outcome, in the order of their ids. */
    const said = (rows: ReadonlyArray<readonly [string, string, unknown]>) => JSON.stringify([...rows].sort(([a], [b]) => (a < b ? -1 : 1)));
    /** The ends of the jobs `jobIds` as their rows hold them. */
    const jobEnds = async (jobIds: readonly string[]): Promise<string> => said((await db.execute<{ job_id: string; state: string; outcome: unknown }>(
        sql`SELECT job_id, state, outcome FROM core.ingest_jobs WHERE job_id IN (${sql.join(jobIds.map((id) => sql`${id}`), sql`, `)})`))
        .map((row) => [row.job_id, row.state, row.outcome] as const));
    /** A stage's clock, stopped at the minute `minute` after STAGE_AT: when its next job is available, and when its jobs end. */
    const clock = (minute: number) => () => stageAt(minute);

    type Planned = {
        readonly ordinal: number; readonly page: number; readonly text: string; readonly isTable: boolean; readonly tier3Ns: string | null;
        readonly tags: string[]; readonly erasureKeys: string[]; readonly pieceKeys: string[]; readonly valueSubjects: unknown; readonly embedding: number[];
        readonly lines: Array<{ readonly tableNo: number; readonly lineNo: number; readonly cells: string[] }>;
    };
    /**
     * A first stage's plan, by the stage's rules (stageOne.ts, compose): each page of the set its newest held write, taken where it was
     * masked under the mark the stage read, else refused and carried from the version a reader sees, no page refused here having an older
     * write held under it; a write naming another list ended as such; every other held write it read superseded; its passages, tables,
     * fingerprint and publication as the stage composes them.
     */
    const planOf = (source: StageOneSource) => {
        const mark = source.document.mark;
        const newest = new Map<number, HeldPage>();
        for (const page of source.held) if (page.versionOrder !== 0) newest.set(page.page, page);
        const taken = [...newest.values()].filter((page) => page.erasureMark === mark);
        const erased = [...newest.values()].filter((page) => page.erasureMark !== mark);
        const anotherList = source.held.filter((page) => page.versionOrder === 0);
        const decided = new Set([...taken, ...erased, ...anotherList].map((page) => page.jobId));
        type Composed = Omit<Planned, 'ordinal' | 'lines'> & { readonly cells: ReadonlyArray<readonly string[]> };
        const carried = (p: StoredPassage): Composed => ({
            page: p.page, text: p.text, isTable: p.isTable, tier3Ns: p.tier3Ns, tags: [...p.tags], erasureKeys: [...p.erasureKeys], pieceKeys: [...p.pieceKeys],
            valueSubjects: p.valueSubjects, embedding: p.embedding !== null && p.embeddingModel === EMBEDDING_SPACE_STAMP ? [...p.embedding] : PRIMARY,
            cells: p.lines.map((line) => line.cells),
        });
        const composed = [1, 2, 3].flatMap((pageNumber): Composed[] => {
            const write = newest.get(pageNumber);
            if (write === undefined || write.erasureMark !== mark) return source.current.filter((p) => p.page === pageNumber).map(carried);
            const n = parseInt(write.memoryId, 16);
            const { text, cells } = pageOf(n);
            return [{ page: pageNumber, text, isTable: cells.length > 0, tier3Ns: write.tier3Ns, tags: [personOf(n)], erasureKeys: [], pieceKeys: [], valueSubjects: null,
                embedding: PRIMARY, cells }];
        });
        let tables = 0;
        const rows = composed.map(({ cells, ...p }, i): Planned => {
            const tableNo = p.isTable ? ++tables : 0;
            return { ...p, ordinal: i + 1, lines: cells.map((line, at) => ({ tableNo, lineNo: at + 1, cells: [...line] })) };
        });
        const latest = [...taken].sort((a, b) => a.receiptTicket - b.receiptTicket).at(-1);
        return {
            mark, read: source.document, rows, taken, erased, anotherList,
            superseded: source.held.filter((page) => !decided.has(page.jobId)),
            fingerprint: sourceFingerprint(rows), forms: rows.filter((p) => p.isTable).map((p) => ({ longForm: p.tags[0]!, shortForm: 'TN' })),
            published: latest === undefined ? null : (latest.request as { publishToSpace?: boolean }).publishToSpace === true,
        };
    };
    /**
     * A first stage's transaction: its plan written by the writer's methods in the order stageOne.ts calls them, `gate` standing for its
     * `gateWriters`, whose read for one writer is the same statement, so that the role runs each statement where the stage runs it. Null
     * where its transition moved no row.
     */
    const firstStage = (job: StageJob, plan: ReturnType<typeof planOf>, published: boolean | null, next: ReadonlyArray<ReturnType<typeof stageJobOf>>) =>
        async (stage: StageTransaction) => {
            const moved = await stage.transitionToFirst(plan.mark, plan.fingerprint, published, plan.read, { ...plan.taken[0]!.writing, zone: null }, plan.taken[0]!.replaces, plan.taken[0]!.administered,
                plan.taken[0]!.writer.kind === 'api_key' ? plan.taken[0]!.writer.actorId : null);
            if (moved === null) return null;
            await stage.takePages(plan.taken, []);
            const families = plan.taken.map((page) => ({ page, family: sealedFamilyOf(page.sealed, page.tier3Ns, page.typeMap) }));
            await stage.gate(families.map(({ family }) => family.epoch));
            const gone = await stage.replaceVersion(moved.briefNs);
            await stage.insertPassages(plan.rows.map((p) => ({
                projectId: job.projectId, documentId: job.documentId, version: job.version, ordinal: p.ordinal, page: p.page, text: p.text, isTable: p.isTable,
                tier3Ns: p.tier3Ns, tags: p.tags, erasureKeys: p.erasureKeys, pieceKeys: p.pieceKeys, valueSubjects: p.valueSubjects, vector: p.embedding,
                embeddingModel: EMBEDDING_SPACE_STAMP,
            })));
            await stage.insertTableLines(plan.rows.flatMap((p) => p.lines.map((line) => ({
                projectId: job.projectId, documentId: job.documentId, tableNo: line.tableNo, lineNo: line.lineNo, page: p.page, ordinal: p.ordinal, cells: line.cells,
            }))));
            await stage.insertForms(plan.forms.map((form) => ({ projectId: job.projectId, documentId: job.documentId, version: job.version, ...form })));
            await stage.pagesVocabulary([], plan.taken.map((page) => ({ page: page.page, entries: [PAGE_ENTRY], uncounted: [], tags: plan.rows.filter((p) => p.page === page.page).flatMap((p) => p.tags) })));
            for (const { page, family } of families) await stage.saveRegistry(page.memoryId, family, { urlWritings: [] });
            await stage.finishPages({
                taken: plan.taken.map((page) => ({ jobId: page.jobId, written: plan.rows.filter((p) => p.page === page.page).length })),
                superseded: plan.superseded.map((page) => page.jobId), anotherList: plan.anotherList.map((page) => page.jobId), erased: plan.erased.map((page) => page.jobId),
                refused: [],
            }, moved.dropped);
            await stage.retireNamespaces(gone.namespaces);
            const follows = plan.taken.some((page) => page.version === job.version && page.follows);
            for (const nextJob of next) await stage.enqueueNext(nextJob, undefined, gone.keyed, { follows, replaced: plan.read.version });
            return { written: plan.rows.length };
        };
    // The document's first stages, versions 1 and 2, both claimed and read while the document has no version, the second committed
    // first: its transition names the mark, its fingerprint and the Space's publication; it takes pages 1 and 2's newest writes,
    // refuses page 3's, masked before the erasure, supersedes page 1's older write and ends the write of another list; the two jobs of
    // its next stage enqueued. Then version 1's: its transition, older than the row's, moves no row, and its job ends succeeded,
    // older_version (runStage, `left`), its publication null, sent here where the guard refuses it, for no composition makes it.
    await run(STEP.stageOne, async () => {
        const before = await stageMark();
        const versionOne = { id: '6e'.repeat(16), pages: '1-3' };
        await received(0x601, 1, before, { pageNumber: 3, version: versionOne });
        await erasureCommitted();
        const mark = before + 1;
        await received(0x602, 2, mark, { pageNumber: 1, version: versionOne });
        await received(0x603, 3, mark, { pageNumber: 2, version: versionOne });
        await received(0x604, 4, mark, { pageNumber: 2, version: { id: versionOne.id, pages: '1-4' } });
        await received(0x605, 5, mark, { pageNumber: 1, version: null }, true);
        const documentId = await stageDocument();
        if (documentId === undefined) return 'no document of the stages was received';
        const jobs = await claimedStages(stageAt(5), [stageJobOf(documentId, 1, 1).jobId, stageJobOf(documentId, 2, 1).jobId]);
        if (typeof jobs === 'string') return jobs;
        const [one, two] = jobs as [StageJob, StageJob];
        const sourceOne = await readStageOneSource(db, one);
        const sourceTwo = await readStageOneSource(db, two);
        if (sourceOne === null || sourceTwo === null) return 'a first stage read no document';
        const planOne = planOf(sourceOne);
        const planTwo = planOf(sourceTwo);
        const committed = await runStage(db, two, clock(30), planTwo.mark, firstStage(two, planTwo, planTwo.published, [stageJobOf(documentId, 2, 2), TWIN_STAGE]));
        const left = await runStage(db, one, clock(30), planOne.mark, firstStage(one, planOne, null, [stageJobOf(documentId, 1, 2)]));
        const [row] = await db.execute<{ version: number; stage: number; fingerprint: string; published: boolean }>(sql`SELECT version, stage,
            source_fingerprint AS fingerprint, space_publication IS NOT NULL AS published FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${documentId}`);
        const [stored] = await db.execute<{ passages: number; lines: number; forms: number }>(sql`SELECT
            (SELECT count(*) FROM core.passages WHERE project_id = ${PROJECT} AND document_id = ${documentId})::int AS passages,
            (SELECT count(*) FROM core.table_lines WHERE project_id = ${PROJECT} AND document_id = ${documentId})::int AS lines,
            (SELECT count(*) FROM core.written_as_one WHERE project_id = ${PROJECT} AND document_id = ${documentId})::int AS forms`);
        const ends = await jobEnds([JOB(0x601), JOB(0x602), JOB(0x603), JOB(0x604), JOB(0x605), one.jobId, two.jobId, stageJobOf(documentId, 2, 2).jobId, TWIN_STAGE.jobId]);
        return first(
            sourceOne.held.length === 4 && sourceTwo.held.length === 5 && sourceOne.receipt?.pages === '1-3' && sourceTwo.receipt?.pages === '1-3' && sourceTwo.receipt.complete
                && sourceOne.document.mark === mark ? undefined
                : `the first stages read ${JSON.stringify([sourceOne.held.length, sourceTwo.held.length, sourceOne.receipt, sourceTwo.receipt, sourceOne.document.mark])}, where version 1 holds its four writes and version 2 one more, each received whole, under the mark ${mark}`,
            committed.kind === 'committed' && committed.value.written === 2 && left.kind === 'left' ? undefined
                : `the first stages came to ${JSON.stringify([committed, left])}, where version 2's commits its two passages and version 1's is left alone`,
            row !== undefined && row.version === 2 && row.stage === 1 && row.fingerprint === planTwo.fingerprint && row.published && JSON.stringify(stored) === '{"passages":2,"lines":2,"forms":1}'
                ? undefined : `the document holds ${JSON.stringify([row, stored])}, where version 2's first stage wrote its row, its two passages, its table's two lines and a form`,
            ends === said([[JOB(0x601), 'refused', STAGE_ENDS.erased], [JOB(0x602), 'succeeded', STAGE_ENDS.left], [JOB(0x603), 'succeeded', STAGE_ENDS.written(1)],
                [JOB(0x604), 'succeeded', STAGE_ENDS.anotherList], [JOB(0x605), 'succeeded', STAGE_ENDS.written(1)], [one.jobId, 'succeeded', STAGE_ENDS.left],
                [two.jobId, 'succeeded', STAGE_ENDS.written(2)], [stageJobOf(documentId, 2, 2).jobId, 'queued', null], [TWIN_STAGE.jobId, 'queued', null]])
                ? undefined : `the jobs ended ${ends}, where each page and each stage ends as the writer says`,
        );
    });
    /** A derived write as the masker's answer to derived.mask hands it, of the version's family `what`: its person or persons proposed, its dictionary and their values. */
    const derivedWrite = (documentId: string, what: string, namespace: string, call: string, sources: readonly string[], persons: readonly string[]): DerivedWriteToSave => ({
        namespace, memoryId: derivedFamily(documentId, 2, what), call, sources: [...sources].sort(), maskedBy: 'masker-service-role',
        identities: persons.map((id) => ({ id, class: 'name', type: 'PERSON', commitment: id.repeat(4) })), epoch: 0, dictionary: [blob(0)],
        values: [...new Set(persons)].map((id) => ({ id, blob: blob(0) })), redactedLarge: 0,
    });
    // The document's second stage, its brief. Its two jobs claimed and its source read at stage 2; an erasure commits, and the stage's
    // transition, naming the mark it read, moves no row: the transaction rolls back, nothing written (runStage, `marked`). The stage
    // reads and commits again: its transition, the write gate, the brief's derived write saved, the brief written, the third stage
    // enqueued. The second job's transition then finds the row where the first left it: nothing written (runStage, `done`).
    await run(STEP.stageTwo, async () => {
        const documentId = await stageDocument();
        if (documentId === undefined) return 'no document of the stages was received';
        const jobs = await claimedStages(STAGE_CLOCK, [stageJobOf(documentId, 2, 2).jobId, TWIN_STAGE.jobId]);
        if (typeof jobs === 'string') return jobs;
        const [job, twin] = jobs as [StageJob, StageJob];
        const brief = (sources: readonly string[]) => derivedWrite(documentId, 'brief', BRIEF_WRITE, `${BRIEF_CALLER}${documentId}`, sources, [BRIEF_PERSON]);
        const secondStage = (source: StageLaterSource) => async (stage: StageTransaction) => {
            if (!await stage.transitionToLater(2, source.document.mark, source.document.sourceFingerprint!, { briefResidue: BRIEF_RESIDUE }, source.material.registryGeneration, 'none')) return null;
            const write = brief([...source.material.writes.keys()]);
            await stage.gate([write.epoch]);
            await stage.saveDerivedWrite(write);
            await stage.writeBrief({
                brief: { title: `The lease of [PERSON_${BRIEF_PERSON}]`, kind: 'lease' }, briefNs: write.namespace, documentPeriod: '[2024-03-01,2024-04-01)',
                documentPeriodLabel: 'March 2024', tags: [`[PERSON_${BRIEF_PERSON}]`], erasureKeys: [], pieceKeys: [], valueSubjects: null,
            }, { entries: [BRIEF_ENTRY], uncounted: [] });
            await stage.enqueueNext(stageJobOf(documentId, 2, 3));
            return { written: 1 };
        };
        const read = await readStageLaterSource(db, job);
        if (read === null) return 'the second stage read no document';
        await erasureCommitted();
        const marked = await runStage(db, job, clock(32), read.document.mark, secondStage(read));
        const twinRead = await readStageLaterSource(db, twin);
        const again = await readStageLaterSource(db, job);
        if (twinRead === null || again === null) return 'the second stage read no document the second time';
        const committed = await runStage(db, job, clock(32), again.document.mark, secondStage(again));
        const done = await runStage(db, twin, clock(32), twinRead.document.mark, secondStage(twinRead));
        const [row] = await db.execute<{ stage: number; brief_ns: string | null; tags: string[] }>(sql`SELECT stage, brief_ns, tags FROM core.documents
            WHERE project_id = ${PROJECT} AND document_id = ${documentId}`);
        const ends = await jobEnds([job.jobId, twin.jobId, stageJobOf(documentId, 2, 3).jobId]);
        const writes = [...read.material.writes.keys()].sort();
        return first(
            read.passages.length === 2 && read.passages[1]?.lines.length === 2 && read.passages[1].lines[1]?.start === read.passages[1].lines[0]!.end + 1 && read.brief === null
                && read.catalog.length === 0 && JSON.stringify(writes) === JSON.stringify([masked(0x603).namespace, masked(0x605).namespace].sort())
                ? undefined : `the second stage read ${JSON.stringify({ passages: read.passages, brief: read.brief, catalog: read.catalog.length, writes })}, where it reads the version's two passages, the table's lines, no brief, no catalog, and the dictionaries of the two writes its passages name`,
            marked.kind === 'marked' && committed.kind === 'committed' && done.kind === 'done' && again.document.mark === read.document.mark + 1
                ? undefined : `the second stage came to ${JSON.stringify([marked, committed, done])}, where it rolls back when the mark moved, commits read again, and its second job finds it done`,
            row?.stage === 2 && row.brief_ns === BRIEF_WRITE && row.tags.join() === `[PERSON_${BRIEF_PERSON}]` ? undefined : `the document holds ${JSON.stringify(row)} after its second stage`,
            ends === said([[job.jobId, 'succeeded', STAGE_ENDS.written(1)], [twin.jobId, 'succeeded', STAGE_ENDS.done], [stageJobOf(documentId, 2, 3).jobId, 'queued', null]])
                ? undefined : `the jobs ended ${ends}, where the stage wrote its brief and its second job nothing`,
        );
    });
    // The document's third stage, its records. Its source read at stage 3 with the project's catalog and the brief; its transition naming
    // the records' mark, with its table's coverage; the write gate; its type brought to the catalog; the records' derived write saved, an
    // id proposed twice among its identities so that the claim's order meets each comparison of two ids (registryWrite.ts,
    // claimIdentities); a record of the type with its participant, no membership, and a lot more of it, RECORD_BATCH, which the records' second
    // statement writes by the type ids the first handed back (documentStages.ts, insertRecords); and the values of the table's passage their subjects.
    await run(STEP.stageThree, async () => {
        const documentId = await stageDocument();
        if (documentId === undefined) return 'no document of the stages was received';
        const jobs = await claimedStages(stageAt(32), [stageJobOf(documentId, 2, 3).jobId]);
        if (typeof jobs === 'string') return jobs;
        const [job] = jobs as [StageJob];
        const source = await readStageLaterSource(db, job);
        if (source === null) return 'the third stage read no document';
        // What a record whose key's text writes marks around a reference is looked for by: no row of the project's yet.
        const held = await keysHeld(db, PROJECT, [{ key: [STAGE_TYPE, [], { party: 'GB-1' }], version: 1 }]);
        if (held.join(' ') !== 'false') return `a key no row holds is told held: ${held.join(' ')}`;
        const { mark } = source.document;
        const fingerprint = source.document.sourceFingerprint!;
        const table = source.passages.find((p) => p.isTable);
        const recordId = recordMemoryId(documentId, 2, 0);
        const publication = source.document.spacePublication as { readonly sourceDigest?: string } | null;
        const evidence = 'leased the flat';
        // A type the stage creates.
        const stageType = { typeName: STAGE_TYPE, version: 1, origin: 'auto', standard: null, description: 'A lease the stages of the gate wrote.',
            fields: [{ name: 'party', type: 'string', description: 'Who leases.', required: false }], unitKey: [], personalValues: [], period: null, succession: 'each',
            subject: [], reference: null, commonOrder: false } as const;
        const committed = await runStage(db, job, clock(34), mark, async (stage) => {
            if (!await stage.transitionToLater(3, mark, fingerprint, { coverage: { [String(table?.lines[0]?.tableNo ?? 1)]: { lines: 2, numbered: 2, recorded: 0 } }, recordsResidue: RESIDUE },
                source.material.registryGeneration, 'written')) return null;
            const write = derivedWrite(documentId, 'records:0', RECORDS_WRITE, `${RECORDS_CALLER}${documentId}`, [...source.material.writes.keys()], [BRIEF_PERSON, RECORD_PERSON, BRIEF_PERSON]);
            await stage.gate([write.epoch]);
            // A type the stage creates, under its writer's lock and within its bound.
            const writer = { kind: 'subject', id: SUBJECT, document: documentId, class: 'person' } as const;
            const { inserted } = await stage.insertTypes([], [stageType], writer);
            await stage.saveDerivedWrite(write);
            const statement = `[PERSON_${RECORD_PERSON}] leases the flat of [PERSON_${BRIEF_PERSON}].`;
            const opening = source.passages[0]!.text.indexOf(evidence);
            const published = (memoryId: string) => (typeof publication?.sourceDigest === 'string'
                ? spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: SUBJECT, memoryId, sourceDigest: publication.sourceDigest }) : null);
            const record = {
                projectId: PROJECT, clusterId: SPACE, memoryId: recordId, ownerKind: 'subject', ownerId: SUBJECT, memoryType: STAGE_TYPE, typeVersion: 1,
                content: statement, extractedFields: { party: `[PERSON_${RECORD_PERSON}]` }, entityAnchors: [`[PERSON_${BRIEF_PERSON}]`, `[PERSON_${RECORD_PERSON}]`],
                spacePublication: published(recordId), tier3Ns: write.namespace, documentId, documentVersion: 2, sourceFingerprint: fingerprint, passageOrdinal: 1, evidence,
                evidenceSpan: `[${opening},${opening + evidence.length})`, eventPeriod: '[2024-03-01,2024-03-02)', eventPeriodLabel: 'the first of March',
                tags: [`[PERSON_${BRIEF_PERSON}]`, `[PERSON_${RECORD_PERSON}]`], erasureKeys: [], pieceKeys: [], erasureMark: mark, vector: PRIMARY,
                embeddingModel: EMBEDDING_SPACE_STAMP,
            };
            const more = Array.from({ length: RECORD_BATCH }, (_, k) => recordMemoryId(documentId, 2, k + 1)).map((memoryId) => ({ ...record, memoryId,
                content: 'TEST A lease of the flat.', extractedFields: { party: 'TEST the tenant' }, entityAnchors: [], spacePublication: published(memoryId), tags: [] }));
            await stage.insertRecords([record, ...more],
                [{ projectId: PROJECT, clusterId: SPACE, memoryId: recordId, ordinal: 1, participant: `[PERSON_${RECORD_PERSON}]`, role: 'tenant' }], new Map());
            await stage.recordsVocabulary([{ memoryId: recordId, entries: [RECORD_ENTRY], uncounted: [], tags: [`[PERSON_${RECORD_PERSON}]`] }],
                inserted.map((type) => ({ typeName: type.typeName, version: type.version, entries: [TYPE_ENTRY], uncounted: [`2${'U'.repeat(20)}`] })));
            await stage.attributePassages(new Map([[table!.ordinal, { [`[AMOUNT_${masked(0x603).namespace}_1]`]: [personOf(0x603)] }]]));
            return { written: 1 + more.length };
        });
        const [counted] = await db.execute<{ values: string[] }>(sql`SELECT COALESCE(pg_catalog.array_agg(c.value ORDER BY c.value), '{}') AS values
            FROM core.vocabulary_counts c WHERE c.project_id = ${PROJECT}`);
        const [record] = await db.execute<{ records_mark: string; erasure_mark: string; participants: number; attributed: boolean }>(sql`SELECT
            d.records_mark::text, m.erasure_mark::text,
            (SELECT count(*) FROM core.record_participants r WHERE r.project_id = m.project_id AND r.memory_id = m.memory_id)::int AS participants,
            (SELECT p.value_subjects IS NOT NULL FROM core.passages p WHERE p.project_id = d.project_id AND p.document_id = d.document_id AND p.is_table) AS attributed
            FROM core.documents d JOIN core.memories m ON m.project_id = d.project_id AND m.document_id = d.document_id
            WHERE d.project_id = ${PROJECT} AND d.document_id = ${documentId} AND m.memory_id = ${recordId}`);
        const [lots] = await db.execute<{ records: number; typed: number }>(sql`SELECT count(*)::int AS records, count(m.type_id)::int AS typed FROM core.memories m
            WHERE m.project_id = ${PROJECT} AND m.document_id = ${documentId}`);
        // The record as a reader reads it, through a graph's traversal from its participant: once, with its one participant.
        const reached = (await readTraversal(db, { reader, scope, start: `[PERSON_${RECORD_PERSON}]`, depth: 1, cap: 60, participants: 12 })).rows
            .map((row) => [row.memoryId, (row.participants ?? []).map((p) => [p.participant, p.role]), row.participantsOfRecord]);
        return first(
            source.brief?.briefNs === BRIEF_WRITE && source.catalog.length > 0 && source.material.writes.has(BRIEF_WRITE) && table !== undefined
                ? undefined : `the third stage read ${JSON.stringify({ brief: source.brief, catalog: source.catalog.map((t) => t.typeName), writes: [...source.material.writes.keys()] })}, where it reads the brief, the catalog and the brief's write`,
            committed.kind === 'committed' && committed.value.written === 1 + RECORD_BATCH ? undefined : `the third stage came to ${JSON.stringify(committed)}, where it commits its records`,
            lots?.records === 1 + RECORD_BATCH && lots.typed === lots.records ? undefined : `the document holds ${JSON.stringify(lots)}, where its two lots' records each hold their type's id`,
            record !== undefined && record.records_mark === String(mark) && record.erasure_mark === String(mark) && record.participants === 1 && record.attributed
                ? undefined : `the record reads ${JSON.stringify(record)}, where it names the mark its stage's transition named and its participant, and the table's values their subjects`,
            [PAGE_ENTRY, RECORD_ENTRY, BRIEF_ENTRY, TYPE_ENTRY, RECORD_PERSON, BRIEF_PERSON].every((value) => counted?.values.includes(value))
                ? undefined : `the project's vocabulary counts ${JSON.stringify(counted)}, where it counts the pages', the brief's, the record's and the type's entries and their tags' ids`,
            JSON.stringify(reached) === JSON.stringify([[recordId, [[`[PERSON_${RECORD_PERSON}]`, 'tenant']], 1]])
                ? undefined : `a traversal from the record's participant read ${JSON.stringify(reached)}, where it reads the record once with its participant`,
        );
    });
    // A new version replacing the one a reader sees, and the stages that write nothing. Version 3's first stage replaces the version
    // before whole and retires the namespaces no row names any more; version 4's enqueues its next stage for later, its page's sender
    // having said that others follow it; version 5's one page, held at its receipt and masked before an erasure committed since, is
    // refused with no transition (finishStagePages). Version 3's second stage, read last: its version is no longer the row's, and its job
    // ends with nothing written, under the write gate (endStageUnwritten).
    await run(STEP.stageReplaced, async () => {
        const documentId = await stageDocument();
        if (documentId === undefined) return 'no document of the stages was received';
        const mark = await stageMark();
        await received(0x606, 11, mark, { pageNumber: 2, version: null });
        await received(0x607, 12, mark, { pageNumber: 3, version: null, follows: true });
        await received(0x608, 13, mark, { pageNumber: 1, version: null });
        // Version 4's page bound to a memory gone since its write, as a write that escaped its deletion's settling is (storeErasure.ts, bindingsSettled):
        // its first stage binds none, and its job names it no more, its reason kept.
        const gone = `doc_${'9d'.repeat(16)}`;
        await db.execute(sql`UPDATE core.ingest_jobs SET replaces_document = ${gone}, replaces_version = 1, replaces_because = 'changed' WHERE job_id = ${JOB(0x607)}`);
        const outcomes: string[] = [];
        for (const [version, minute] of [[3, 11], [4, 12]] as const) {
            const jobs = await claimedStages(stageAt(minute), [stageJobOf(documentId, version, 1).jobId]);
            if (typeof jobs === 'string') return jobs;
            const [job] = jobs as [StageJob];
            const source = await readStageOneSource(db, job);
            if (source === null) return `version ${version}'s first stage read no document`;
            const plan = planOf(source);
            const committed = await runStage(db, job, clock(37 + version), plan.mark, firstStage(job, plan, plan.published, [stageJobOf(documentId, version, 2)]));
            outcomes.push(committed.kind);
        }
        const [names] = await db.execute<{ kept: string[] }>(sql`SELECT COALESCE(pg_catalog.array_agg(ns ORDER BY ns), '{}') AS kept FROM core.tier3_namespaces
            WHERE project_id = ${PROJECT} AND ns IN (${masked(0x603).namespace}, ${masked(0x605).namespace}, ${RECORDS_WRITE})`);
        await erasureCommitted();
        const erased = await claimedStages(stageAt(13), [stageJobOf(documentId, 5, 1).jobId]);
        if (typeof erased === 'string') return erased;
        const [fifth] = erased as [StageJob];
        const source = await readStageOneSource(db, fifth);
        if (source === null) return 'version 5\'s first stage read no document';
        const plan = planOf(source);
        if (plan.taken.length > 0 || plan.erased.length !== 1) return `version 5's first stage planned ${JSON.stringify({ taken: plan.taken.length, erased: plan.erased.length })}, where its page is refused`;
        // And its page as one its contract refused (the same page, which the erased end finished first: the statement runs as the role,
        // its row no longer held, and moves nothing -- the privileges it takes are what the gate holds).
        await finishStagePages(db, fifth, clock(42), {
            erased: plan.erased.map((page) => page.jobId), anotherList: [],
            refused: plan.erased.map((page) => ({ jobId: page.jobId, outcome: { reason: 'invalid_request' as const, paths: ['/source/content'] } })),
        });
        // The stage's own end, the worker's, with the pages it leaves (documentStages.ts, finishFirstStage): none here, each ended.
        const ended = await finishFirstStage(db, fifth, { state: 'refused', outcome: STAGE_ENDS.erased }, stageAt(42));
        const late = await claimedStages(stageAt(40), [stageJobOf(documentId, 3, 2).jobId]);
        if (typeof late === 'string') return late;
        const [lateJob] = late as [StageJob];
        const lateRead = await readStageLaterSource(db, lateJob);
        if (lateRead === null || lateRead.document.version === 3) return `version 3's second stage read ${JSON.stringify(lateRead?.document)}, where version 4 holds the row`;
        await endStageUnwritten(db, lateJob, clock(43), 'left');
        const [row] = await db.execute<{ version: number; records: number; passages: number }>(sql`SELECT d.version,
            (SELECT count(*) FROM core.memories m WHERE m.project_id = d.project_id AND m.document_id = d.document_id)::int AS records,
            (SELECT count(*) FROM core.passages p WHERE p.project_id = d.project_id AND p.document_id = d.document_id)::int AS passages
            FROM core.documents d WHERE d.project_id = ${PROJECT} AND d.document_id = ${documentId}`);
        const ends = await jobEnds([JOB(0x606), JOB(0x607), JOB(0x608), lateJob.jobId, fifth.jobId]);
        const [brief] = await db.execute<{ due: number }>(sql`SELECT (EXTRACT(EPOCH FROM available_at) * 1000)::float8 AS due FROM core.ingest_jobs
            WHERE job_id = ${stageJobOf(documentId, 4, 2).jobId}`);
        const [named] = await db.execute<{ document: string | null; job: string | null; because: string | null }>(sql`SELECT
            (SELECT d.replaces_document FROM core.documents d WHERE d.project_id = ${PROJECT} AND d.document_id = ${documentId}) AS document,
            j.replaces_document AS job, j.replaces_because AS because FROM core.ingest_jobs j WHERE j.job_id = ${JOB(0x607)}`);
        // A page of a version of two pages of another document, its second never sent, received long before every other: past its
        // document's horizon it ends, failed, version_incomplete (endHeldPastHorizon), the only page that quiet; its request holding a key of
        // a name in clear, the end counted among the deletions of the project's texts (stepAsks.ts, textsCounted).
        const arrived = new Date('2026-01-05T00:00:00Z');
        const quiet = await enqueueMaskedIngest(db, { writing: { speaker: 'person', source: 'document', host: null },
            jobId: JOB(0x609), projectId: PROJECT, clusterId: SPACE, memoryId: (0x609).toString(16).padStart(32, '0'), actor: { kind: 'subject', subject: SUBJECT, logoutOrder: 0 },
            idempotencyKeyDigest: (0x609).toString(16).padStart(64, '0'), projectIncarnationId: await incarnation(), request: { source: { type: 'text', erasureKeys: [`ek1_${'9b'.repeat(32)}`] } }, sealed: masked(0x609),
            at: arrived, page: { sourceDoc: `pdf_${'9b'.repeat(8)}`, pageNumber: 1, version: { id: '9b'.repeat(16), pages: '1-2' } }, item: null, erasureMark: await stageMark(), registryGeneration: 0,
            receiptTicket: await ticket(),
        });
        const documentsPast = (await endHeldPastHorizon(db, new Date(arrived.getTime() + 3_600_001), 3_600_000, 10)).found;
        const horizonEnds = await jobEnds([JOB(0x609)]);
        // The vocabulary a question of the writer's would carry: the pages' of version 4, and nothing of the brief and the records the replacement took.
        const { summary } = await readViewVocabulary(db, PROJECT, viewParts({ kind: 'subject', subject: SUBJECT }, [SPACE]));
        return first(
            summary.entries.includes(PAGE_ENTRY) && !summary.entries.includes(BRIEF_ENTRY) && !summary.entries.includes(RECORD_ENTRY) ? undefined
                : `the writer's view's summary reads ${JSON.stringify(summary)}, where it holds the pages' entry and none of the brief's and the record's the replacement took`,
            outcomes.join() === 'committed,committed' && ended ? undefined : `versions 3 and 4 came to ${outcomes.join()}, and version 5's end ${ended ? 'was' : 'was not'} written`,
            brief?.due === stageAt(41).getTime() + BRIEF_AFTER_MS ? undefined
                : `version 4's brief is due ${brief === undefined ? 'never' : brief.due - stageAt(41).getTime()} ms after its first stage, where its page said that others follow it`,
            quiet.ok && documentsPast === 1 && horizonEnds === said([[JOB(0x609), 'failed', VERSION_INCOMPLETE]]) ? undefined
                : `the page past its horizon came to ${horizonEnds}, ${documentsPast} document(s) found, where it ends failed, version_incomplete`,
            names?.kept.join() === masked(0x605).namespace ? undefined
                : `the namespaces ${JSON.stringify(names?.kept)} are left, where the replacement retired the table's write and the records' and kept the page it carries`,
            row !== undefined && row.version === 4 && row.records === 0 && row.passages === 3 ? undefined : `the document holds ${JSON.stringify(row)}, where version 4 holds its three passages and no record`,
            JSON.stringify(named) === '{"document":null,"job":null,"because":"changed"}' ? undefined
                : `version 4 and its page name ${JSON.stringify(named)} as replaced, where a memory gone at its transition is named by neither, the page's reason kept`,
            ends === said([[JOB(0x606), 'succeeded', STAGE_ENDS.written(1)], [JOB(0x607), 'succeeded', STAGE_ENDS.written(1)], [JOB(0x608), 'refused', STAGE_ENDS.erased],
                [lateJob.jobId, 'succeeded', STAGE_ENDS.left], [fifth.jobId, 'refused', STAGE_ENDS.erased]])
                ? undefined : `the jobs ended ${ends}, where the pages taken, the page refused and the stages that wrote nothing end as the writer says`,
        );
    });
    // The feed's read, as the role makes it: what changed in the subject's Space from the start, and narrowed to a type none holds, nothing
    // (documentChanges.ts, readChanges).
    await run(STEP.feed, async () => {
        const read = { reader: { kind: 'subject', subject: SUBJECT } as const, scope: { projectId: PROJECT, clusterIds: [SPACE] }, after: 0, owners: TEST_CHANGE_OWNERS };
        const all = await readChanges(db, { ...read, filters: {} });
        const typed = await readChanges(db, { ...read, filters: { typeIds: [`typ_${'0'.repeat(24)}`] } });
        return all.rows.length > 0 && typed.rows.length === 0 ? undefined
            : `read ${all.rows.length} change(s), then ${typed.rows.length} of a type none holds, where the subject's document changed and the type is none's`;
    });
    // The tombstones' sweep: one written past its keep deleted, then none; one within it kept (documentChanges.ts, sweepTombstones).
    await run(STEP.tombstoneSweep, async () => {
        const row = (n: number) => ({ projectId: PROJECT, clusterId: SPACE, documentId: `doc_${n.toString(16).padStart(32, '0')}`, ownerKind: 'subject', ownerId: SUBJECT,
            version: 1, stage: 1, change: 'deleted', changes: 2, source: 'document', speaker: 'person', versionAt: SESSION_AT });
        await db.insert(documentChanges).values([{ ...row(0xd01), changedAt: sql`pg_catalog.now() - interval '31 days'` as unknown as Date }, row(0xd02)]);
        const swept = [await sweepTombstones(db, 10), await sweepTombstones(db, 10)];
        const kept = (await db.execute<{ id: string }>(sql`SELECT document_id AS id FROM core.document_changes WHERE document_id IN (${row(0xd01).documentId}, ${row(0xd02).documentId})`))
            .map((k) => k.id);
        return swept.join() === '1,0' && kept.join() === row(0xd02).documentId ? undefined
            : `swept ${swept.join()} and kept ${kept.join()}, where the tombstone past its keep goes, then none, and the one within it stays`;
    });
    // A stage's commit reads them so for a key's job, in its transaction, under its locks (documentStages.ts, gate).
    await run(STEP.lockedWriteFactsOfKey, async () => {
        const { facts, keys } = await db.transaction((tx) => readSpaceWriteFactsOfKeys(tx, space, [KEY_ID], () => keyProof.at));
        const key = keys.get(KEY_ID)!;
        return key.holds && key.caller.spaceIds.join() === SPACE && facts.cluster !== null && !facts.subjectIsClusterMember
            ? undefined : `read ${JSON.stringify({ facts, key })}, where the key holds at a stage's commit, its Space the fixture's`;
    });
    // The masker's wraps, every statement of their repository, on bytes of this file's own: the minting's two inserts, and the
    // rotation of K_wrap, whose read runs from the first and after a cursor, its two forms, and whose read of a row's re-wrap by
    // its whole identity runs once the re-wraps are written.
    await run(STEP.wrapsMint, async () => {
        await insertRootWrap(db, { projectId: PROJECT, generation: 0, keyId: WRAP_KID, ciphertext: wrapBytes(1) });
        await insertEpochWrap(db, { projectId: PROJECT, clusterId: SPACE, epoch: 0, keyId: WRAP_KID, ciphertext: wrapBytes(2) });
        return undefined;
    });
    await run(STEP.wrapsRotation, async () => {
        const firstPage = await readWrapsSealedUnder(db, WRAP_KID, { after: null, limit: 1 });
        const secondPage = firstPage.length === 1 ? await readWrapsSealedUnder(db, WRAP_KID, { after: firstPage[0], limit: 1 }) : [];
        const rewrapped = [...firstPage, ...secondPage].map((w) => ({ ...w, keyId: WRAP_NEW_KID }));
        const written = await writeRewrappedWraps(db, rewrapped);
        const again = await writeRewrappedWraps(db, rewrapped);
        const twin = secondPage.length === 1 ? await readRewrap(db, secondPage[0], WRAP_NEW_KID) : null;
        const deleted = await deleteWrapsRewrapped(db, WRAP_KID, WRAP_NEW_KID);
        return first(
            firstPage[0]?.clusterId === null && secondPage[0]?.clusterId === SPACE ? undefined
                : `read ${JSON.stringify([...firstPage, ...secondPage].map((w) => w.clusterId))} a page at a time, where the root comes first and then the Space's epoch key`,
            written === 2 && again === 0 ? undefined : `wrote ${written} re-wrap(s) and then ${again}, where two are written and then none`,
            twin?.purpose === 2 && twin.clusterId === SPACE && twin.keyId === WRAP_NEW_KID && sameBytes(twin.ciphertext, wrapBytes(2)) ? undefined
                : `read ${JSON.stringify(twin && { ...twin, ciphertext: twin.ciphertext.length })} as the epoch key's re-wrap, where it is the row written under the new kid`,
            deleted === 2 ? undefined : `deleted ${deleted} wrap(s) of the old kid, where both are`,
        );
    });
    // The registry's part of a page: what the worker reads again, the map of an identity and the wraps a reseal goes between. A stage
    // saves a write's registry with its own rows (StageTransaction.saveRegistry, the stages' steps above).
    const registryId = 'a1'.repeat(8);
    await run(STEP.registryReads, async () => {
        const [written] = await db.execute<{ inserted: number }>(sql`WITH inserted AS (INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${PROJECT}, ${registryId}, 'name', 'PERSON', ${`${registryId}${'d'.repeat(48)}`}) RETURNING 1) SELECT count(*)::int AS inserted FROM inserted`);
        const [map, whole] = [await readTypeMap(db, PROJECT, [registryId]), await readTypeMap(db, PROJECT, [registryId], [registryId])];
        const wraps = await readResealWraps(db, PROJECT, SPACE, 0);
        return first(
            written.inserted === 1 && map[registryId] === 'PERSON' && whole[registryId] === 'PERSON' ? undefined : `read the map ${JSON.stringify([map, whole])}`,
            wraps === null || wraps.to.every((wrap) => wrap.purpose === 2) ? undefined : `read the wraps of a reseal ${JSON.stringify({ to: wraps.to.map((wrap) => wrap.purpose) })}, where the Space's epoch key is in service`,
        );
    });
    // A generation of the project's identities, published as the role (identityGenerations.ts): two identities of its own, one linked to the other.
    const [linked, root] = ['b1'.repeat(8), 'b0'.repeat(8)];
    await run(STEP.identityPublication, async () => {
        for (const id of [linked, root]) {
            await db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
                VALUES (${PROJECT}, ${id}, 'name', 'PERSON', ${`${id}${'e'.repeat(48)}`})`);
        }
        const generation = await db.transaction((tx) => publishGeneration(tx, PROJECT, [{ id: linked, root }]));
        const [read] = await db.execute<{ g: string; links: string }>(sql`SELECT (SELECT pg_catalog.max(generation) FROM core.identity_generations WHERE project_id = ${PROJECT})::text AS g,
            (SELECT pg_catalog.count(*) FROM core.identity_roots WHERE project_id = ${PROJECT} AND entity_id = ${linked} AND root_id = ${root})::text AS links`);
        return first(generation === 1 && read?.g === '1' && read.links === '1' ? undefined : `published ${generation} and read ${JSON.stringify(read)}, where generation 1 holds its link`);
    });
    // The inputs of the project's classes, written and read as the role (identityInputs.ts): a link, a veto replacing it, the link again.
    await run(STEP.identityInputs, async () => {
        const adminProof = { tokenHash: bearerSecretHash(INPUTS_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const pair = [root, linked] as const;
        const inputs = (write: InputsWrite, version: number, key: string) =>
            db.transaction((tx) => writeIdentityInputs(tx, adminProof, PROJECT, write, adminProof.at, version, { keyDigest: key.repeat(64), fingerprint: key.repeat(64), outcome: {} }));
        const written = [
            await inputs({ action: 'identities_linked', vetoes: [], link: { pair, type: null }, lifted: [] }, 2, 'a'),
            await inputs({ action: 'identities_vetoed', vetoes: [pair], link: null, lifted: [] }, 3, 'b'),
            await inputs({ action: 'identities_linked', vetoes: [], link: { pair, type: null }, lifted: [] }, 4, 'c'),
        ];
        const read = await readIdentityInputs(db, PROJECT, [...pair]);
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the inputs' session was not logged out: ${JSON.stringify(loggedOut)}`,
            written.every((w) => w.written === 1 && w.caller.session?.subject === SUBJECT) ? undefined : `the inputs written answered ${JSON.stringify(written)}`,
            read.vetoes.length === 0 && read.links.map((l) => `${l.a}:${l.b}:${l.version}`).join() === `${root}:${linked}:4` && read.types.get(root) === 'PERSON' && read.version === 2
                ? undefined : `the inputs read ${JSON.stringify({ ...read, types: Object.fromEntries(read.types) })}`,
        );
    });
    // The project's classes written as the role (identityClasses.ts): two identities of their own linked, then one unmerged from the other.
    await run(STEP.identityClasses, async () => {
        const adminProof = { tokenHash: bearerSecretHash(CLASSES_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const [low, high] = ['c0'.repeat(8), 'c1'.repeat(8)];
        for (const id of [low, high]) {
            await db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
                VALUES (${PROJECT}, ${id}, 'name', 'PERSON', ${`${id}${'f'.repeat(48)}`})`);
        }
        const asked = (n: string, generation: number | null) => ({ keyDigest: n.repeat(64), fingerprint: n.repeat(64), generation });
        const linkedBy = await writeClasses(db, GATE_MASKER, adminProof, PROJECT, { kind: 'link', pair: [high, low], type: null }, asked('1', null), adminProof.at);
        const parted = await writeClasses(db, GATE_MASKER, adminProof, PROJECT, { kind: 'unmerge', members: [high] }, asked('2', 2), adminProof.at);
        const again = await writeClasses(db, GATE_MASKER, adminProof, PROJECT, { kind: 'unmerge', members: [high] }, asked('2', 2), adminProof.at);
        const lifted = await writeClasses(db, GATE_MASKER, adminProof, PROJECT, { kind: 'removal', unmerge: 3 }, asked('3', 3), adminProof.at);
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the classes' session was not logged out: ${JSON.stringify(loggedOut)}`,
            linkedBy.generation === 2 && linkedBy.classes.map((c) => c.members.join()).join(';') === `${low},${high}` ? undefined : `the link answered ${JSON.stringify(linkedBy)}`,
            parted.generation === 3 && parted.classes.map((c) => c.members.join()).join(';') === `${low};${high}` ? undefined : `the unmerge answered ${JSON.stringify(parted)}`,
            again.repeated === true && again.generation === 3 ? undefined : `the unmerge asked again with its key answered ${JSON.stringify(again)}`,
            lifted.generation === 4 && lifted.classes.map((c) => c.members.join()).join(';') === `${low};${high}` ? undefined : `the removal answered ${JSON.stringify(lifted)}`,
        );
    });
    // An administrator's list of the project's identities, as the role (identityList.ts): masked, in clear from a live data session with
    // its audit line, and from a session that holds nowhere, refused before any line; the edge's caller, a live child and a bound digest.
    await run(STEP.identityList, async () => {
        const at = SESSION_AT.getTime() + 1_000;
        const listing = await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(LIST_BEARER), createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const read = (session: string) => ({ subject: SUBJECT, recipient: { kind: 'session' as const, session }, want: 'identities' as const, clear: EXIT_FAMILIES, at });
        const masked = await readIdentityList(db, PROJECT, SUBJECT, { limit: 25, after: '', clear: null, pairs: 0, materialBytes: LIST_MATERIAL_MOST_BYTES });
        const clear = await readIdentityList(db, PROJECT, SUBJECT, { limit: 25, after: '', clear: read(listing ?? ''), pairs: 10, materialBytes: LIST_MATERIAL_MOST_BYTES });
        const gone = await readIdentityList(db, PROJECT, SUBJECT, { limit: 25, after: '', clear: read(randomUUID()), pairs: 0, materialBytes: LIST_MATERIAL_MOST_BYTES }).then(() => null, (error: unknown) => error);
        const lines = await db.execute(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM core.audit_logs WHERE action = 'served_in_clear' AND target_collection = 'identities' AND project_id = ${PROJECT}`) as unknown as Array<{ n: number }>;
        const child = { tokenHash: bearerSecretHash(EDGE_CHILD), at: SESSION_AT.getTime() + 1_000, audience: 'edge-rest' } as const;
        const edge = await readEdgeListCaller(db, PROJECT, child);
        const bound = await readEdgeListCaller(db, PROJECT, { ...child, tokenHash: bearerSecretHash(EDGE_MOTHER) });
        const loggedOut = await sessions.revoke({ tokenHash: bearerSecretHash(LIST_BEARER), at, thumbprint: KEY_THUMBPRINT });
        return first(
            loggedOut.revoked ? undefined : `the list's session was not logged out: ${JSON.stringify(loggedOut)}`,
            masked.page.length > 0 && masked.material === null ? undefined : `the masked list read ${JSON.stringify(masked)}`,
            clear.page.length === masked.page.length && clear.material !== null ? undefined : `the list in clear read ${JSON.stringify(clear)}`,
            gone instanceof CredentialWithdrawn && gone.reason === 'no_live_session' ? undefined : `a session that holds nowhere read ${String(gone)}`,
            lines[0]?.n === 1 ? undefined : `${String(lines[0]?.n)} audit line(s) of the list, where its read in clear wrote one`,
            edge.credential?.subject === EDGE_SUBJECT && 'projectLive' in edge && edge.projectLive ? undefined : `the edge's caller read ${JSON.stringify(edge)}, where the child is live`,
            bound.credential === null && bound.bound ? undefined : `the edge's caller read ${JSON.stringify(bound)} for the mother's digest, where it is a bound credential's`,
        );
    });
    // A person's erasure as an administrator asks it, as the role (personErasures.ts): the identity the classes' step unmerged, proposed,
    // confirmed, its operation and its state read, the project's erasures listed, and those not finished past it; and a candidate's passage
    // (storeErasure.ts).
    await run(STEP.personErasures, async () => {
        const adminProof = { tokenHash: bearerSecretHash(ERASURE_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const hers = 'c0'.repeat(8);
        const proposal = await readErasureProposal(db, adminProof, PROJECT, hers);
        const passages = await candidatePassages(db, PROJECT, [{ tag: `[PERSON_${root}]`, ns: null }]);
        const erasureId = `era_${'e'.repeat(32)}`;
        const operation = { keyDigest: 'a'.repeat(64), fingerprint: 'b'.repeat(64) };
        const confirmed = await confirmErasure(db, adminProof, { projectId: PROJECT, erasureId, identity: hers, generation: proposal.generation, identities: [hers], at: adminProof.at, operation }, TEST_CHANGE_OWNERS);
        const named = await readErasureOperation(db, adminProof, PROJECT, SUBJECT, operation.keyDigest);
        const state = await readPersonErasure(db, adminProof, PROJECT, erasureId);
        const listed = await listPersonErasures(db, adminProof, PROJECT, null, null, 25);
        const unfinished = await listPersonErasures(db, adminProof, PROJECT, ['confirmed', 'erasing'], erasureId, 25);
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the erasure's session was not logged out: ${JSON.stringify(loggedOut)}`,
            proposal.found && proposal.candidates.map((c) => c.id).join() === hers ? undefined : `the proposal answered ${JSON.stringify(proposal)}`,
            passages.every((p) => p.tag === `[PERSON_${root}]` && p.ns === null) ? undefined : `the candidates' passages read ${JSON.stringify(passages)}`,
            confirmed.created === erasureId && named.named?.erasureId === erasureId && state.erasure?.step === 0 ? undefined
                : `the confirmation answered ${JSON.stringify({ confirmed, named, state })}`,
            listed.entries.map((e) => `${e.erasureId} ${e.state}`).join() === `${erasureId} confirmed` && unfinished.known && unfinished.entries.length === 0 ? undefined
                : `the erasures listed read ${JSON.stringify({ listed, unfinished })}`,
        );
    });
    // A person's requests, a member's and an end user's of the key's app, about the identity the erasure's step proposed.
    await run(STEP.personRequests, async () => {
        const memberProof = { tokenHash: bearerSecretHash(REQUESTS_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: memberProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        const ofHers: AskedOfIdentities = { kind: 'erasure', identity: 'c0'.repeat(8), other: null };
        const asking: Asking = { projectId: PROJECT, requestId: `req_${'5e'.repeat(12)}`, asked: ofHers, at: memberProof.at };
        const asked = await askAsMember(db, memberProof, asking);
        const again = await askAsMember(db, memberProof, { ...asking, requestId: `req_${'5d'.repeat(12)}` });
        const hers = await readRequestAsMember(db, memberProof, PROJECT, asking.requestId);
        const byKey = { ...asking, requestId: `req_${'5f'.repeat(12)}` };
        const keyRead = await readAskUnderKey(db, keyProof, END_USER, PROJECT, ofHers);
        const keyAsked = await askUnderKey(db, keyProof, END_USER, byKey);
        const keyHers = await readRequestUnderKey(db, keyProof, END_USER, PROJECT, byKey.requestId);
        const listed = await listPersonRequests(db, memberProof, PROJECT, null, 1);
        const next = await listPersonRequests(db, memberProof, PROJECT, listed.entries[0]?.requestId ?? null, 1);
        const closed = await closePersonRequest(db, memberProof, PROJECT, asking.requestId, 'done', memberProof.at + 1);
        const loggedOut = await sessions.revoke(memberProof);
        return first(
            loggedOut.revoked ? undefined : `the requests' session was not logged out: ${JSON.stringify(loggedOut)}`,
            asked.made?.requestId === asking.requestId && again.made === null && again.found?.requestId === asking.requestId
                ? undefined : `the member's asking came to ${JSON.stringify([asked, again])}, where it writes once and is found again`,
            hers.request?.requestId === asking.requestId ? undefined : `the member read ${JSON.stringify(hers)}, where her request is`,
            keyRead.key !== null && keyRead.endUserMinted && keyRead.held && keyRead.found === null && keyAsked.admitted && keyAsked.made?.requestId === byKey.requestId
                && keyHers.key !== null && keyHers.request?.requestId === byKey.requestId
                ? undefined : `the end user's asking came to ${JSON.stringify([keyRead, keyAsked, keyHers])}, where her request is written and read`,
            listed.entries.length === 1 && listed.more && next.known && next.entries.length === 1 ? undefined : `the list read ${JSON.stringify([listed, next])}, where two pages hold one each`,
            closed.closed?.state === 'done' ? undefined : `the closure came to ${JSON.stringify(closed)}, where the request is done`,
        );
    });
    // The tools' reads of a tag's class, as the role, at the generation the project's classes stand at (storeReads.ts, askedClass).
    await run(STEP.storeClasses, async () => {
        const [g] = await db.execute<{ g: string }>(sql`SELECT pg_catalog.max(generation)::text AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`);
        const read = { reader: { kind: 'subject' as const, subject: SUBJECT }, scope: { projectId: PROJECT, clusterIds: [SPACE] }, generation: Number(g!.g) };
        const asked = `[PERSON_${root}]`;
        const ran = [
            await readCountedRecords(db, { ...read, participant: asked, mentions: asked, rolesOf: asked, take: { rows: 25 } }),
            await readCountedPassages(db, { ...read, tag: asked, take: { rows: 10 } }),
            await readRoles(db, { ...read, participant: asked }),
            await readNamePairs(db, { ...read, tag: asked }),
            await readWrittenAsOne(db, { ...read, forms: [asked], classOf: asked, saidIn: true }),
            await readPassagePlaces(db, { ...read, tags: [asked], classOf: asked }),
            await readRecordPlaces(db, { ...read, tags: [asked], classOf: asked }),
            await readTraversal(db, { ...read, start: asked, depth: 2, forms: [asked], cap: 60, participants: 12 }),
            // A type's units formed at the generation with no class asked, held to the generation as a class's read is.
            await readUnitPage(db, { ...read, day: '2026-06-30', typeId: `typ_${'0a'.repeat(12)}`, keyFields: ['role'], rows: 25, walkMost: WALK_US_MOST }),
        ];
        // The classes a model is told, at the first generation, which linked two: by the search it answers from and by a step's own read.
        const [linked, itsRoot] = ['b1'.repeat(8), 'b0'.repeat(8)];
        const told = [(await searchPassagesAnswering(db, { ...read, generation: 1, question: `Who is [PERSON_${linked}]?`, vector: [1, ...new Array<number>(1535).fill(0)],
            embeddingModel: EMBEDDING_SPACE_STAMP, day: dayAt(Date.now()) })).classes, await readClasses(db, { ...read, generation: 1 }, [linked, itsRoot])];
        // What a release tells its prompt by: the identities of the classes of the names it lets out, read by the statement that reads its material.
        await db.execute(sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${PROJECT}, 'PERSON', 'on_request', 'on_request')
            ON CONFLICT (project_id, family) DO UPDATE SET release_policy = 'on_request'`);
        const [project] = await db.execute<{ incarnation: string }>(sql`SELECT incarnation_id::pg_catalog.text AS incarnation FROM core.projects WHERE project_id = ${PROJECT}`);
        const { releasedNames } = await readAnswerMaterial(db, { reader: read.reader, scope: read.scope },
            { shown: [], restsOn: [], namespaces: [], results: [], cards: [], identities: [], written: [], documents: [], versions: [] },
            { subject: KEY_ID, recipient: { kind: 'key', key: KEY_ID }, want: 'reason', clear: EXIT_FAMILIES, at: SESSION_AT.getTime() + 1_000,
                release: { tags: [`[PERSON_${linked}]`], destination: 'test-destination', retentionDays: 400, incarnation: project!.incarnation, generation: 1 } });
        await db.execute(sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'PERSON'`);
        return first(ran.length === 9 && read.generation >= 1 ? undefined : `the class's reads ran at generation ${read.generation}`,
            JSON.stringify(releasedNames) === JSON.stringify([{ tags: [`[PERSON_${linked}]`], identities: [itsRoot, linked] }]) ? undefined : `the names of a release are ${JSON.stringify(releasedNames)}`,
            ...told.map((classes) => (JSON.stringify([...classes]) === JSON.stringify([[linked, itsRoot]]) ? undefined : `the classes a model is told are ${JSON.stringify([...classes])}`)));
    });
    // What the masker reads of a person's stores, as the role (erasureMaterial.ts): an identity of its own with its value and a write's
    // dictionary written here, so that no other step's rows are read; the value read with its wraps, the dictionary held, then replaced.
    await run(STEP.erasureMaterial, async () => {
        const [id, ns] = ['e0'.repeat(8), 'e1'.repeat(8)];
        const blob = `01${'00'.repeat(VALUE_BLOB_BYTES - 1)}`;
        await db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${PROJECT}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`);
        await db.execute(sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${PROJECT}, ${SPACE}, ${id}, pg_catalog.decode(${blob}, 'hex'))`);
        await db.execute(sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
            VALUES (${PROJECT}, ${ns}, 'family', ${SPACE}, ${'e2'.repeat(16)}, '{}')`);
        await db.execute(sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
            VALUES (${PROJECT}, ${ns}, 1, 1, ${SPACE}, ${'e2'.repeat(16)}, pg_catalog.decode(${blob}, 'hex'))`);
        const material = await readHandleMaterial(db, PROJECT, [id]);
        const sealed = material.identities.length === 1 ? material.identities[0]!.sealed : null;
        const held = await db.transaction(async (tx) => {
            const dictionary = await holdDictionary(tx, PROJECT, ns);
            if (dictionary !== null) await replaceDictionary(tx, PROJECT, ns, dictionary, dictionary.pieces);
            return dictionary;
        });
        return first(
            sealed !== null && 'value' in sealed && sealed.value === Buffer.from(blob, 'hex').toString('base64url') ? undefined
                : `the handles' material read ${JSON.stringify(material)}`,
            held !== null && held.pieces.length === 1 && held.memoryId === 'e2'.repeat(16) ? undefined : `the dictionary held ${JSON.stringify(held)}`,
        );
    });
    // A person's identities erased, as the role (identityClasses.ts): the two the classes' step linked and unmerged, the classes published again.
    await run(STEP.identityErasure, async () => {
        const erased = ['c0'.repeat(8), 'c1'.repeat(8)];
        let recorded = false;
        const done = await eraseIdentities(db, GATE_MASKER, { projectId: PROJECT, tags: erased.map((id) => `[PERSON_${id}]`), erasureKeys: [], pieceKeys: [] }, erased,
            { passages: [], writes: [] }, { keep: async () => { recorded = true; } });
        return first(done.identities === 2 && recorded ? undefined : `the identities' erasure answered ${JSON.stringify({ done, recorded })}`);
    });
    // A day's batch of identities served as the deletions' runner serves it (identityRetirement.ts): a name with its value no row holds, a name kept
    // keyless and an id the registry holds no more, its candidates read a page by their key; the first's handles asked, each tested, the unknown let
    // go at the addition read, the two names retired in one erasure of identities that takes them out of the batch, decides its day and asks the
    // upkeep of what it took. After the erasure of a person's identities, on the classes its masker sealed.
    await run(STEP.dayBatch, async () => {
        const [valued, keyless, unknown] = ['e6'.repeat(8), 'e7'.repeat(8), 'e8'.repeat(8)];
        await db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${PROJECT}, ${valued}, 'name', 'PERSON', ${valued.repeat(4)}), (${PROJECT}, ${keyless}, 'name', 'PERSON', ${keyless.repeat(4)})`);
        await db.execute(sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
            VALUES (${PROJECT}, ${SPACE}, ${valued}, pg_catalog.decode(${Buffer.from(blob(0)).toString('hex')}, 'hex'))`);
        await db.execute(sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${PROJECT}, ${keyless}, NULL, 0)`);
        const at = new Date(SESSION_AT.getTime() + 20 * RETIREMENT_PERIOD_MS);
        await db.execute(sql`UPDATE core.identity_steps SET retire_due_at = ${at.toISOString()}::timestamptz, retire_attempts = 0, retire_available_at = NULL WHERE project_id = ${PROJECT}`);
        await db.execute(sql`INSERT INTO core.retiring_identities (project_id, identity_id, addition)
            SELECT ${PROJECT}, i.id, pg_catalog.pg_current_xact_id()::text::int8 FROM pg_catalog.unnest(ARRAY[${valued}, ${keyless}, ${unknown}]::text[]) AS i(id)`);
        const owed = await owedRetirement(db, '', at);
        const handles = async (request: { readonly identities: ReadonlyArray<{ readonly id: string }> }) => ({
            identities: request.identities.map(({ id }) => ({ id, erasureKeys: [`ek1_${id.repeat(8)}`], pieceKeys: [] })) });
        const served = owed === null ? null : await retireBatch(db, { ...GATE_MASKER, erasureHandles: handles }, owed, at, new AbortController().signal);
        const [left] = await db.execute(sql`SELECT (SELECT pg_catalog.count(*) FROM core.retiring_identities r WHERE r.project_id = s.project_id)::int AS waiting, s.retire_due_at
            FROM core.identity_steps s WHERE s.project_id = ${PROJECT}`) as unknown as Array<{ waiting: number; retire_due_at: Date | null }>;
        const named = await db.execute(sql`SELECT entity_id FROM core.entity_identity WHERE project_id = ${PROJECT} AND entity_id IN (${valued}, ${keyless})`);
        return first(
            owed?.projectId === PROJECT ? undefined : `the batch read ${JSON.stringify(owed)}, where its three candidates wait`,
            served?.retired === 2 && served.held === 0 && left?.waiting === 0 && left.retire_due_at === null && named.length === 0
                ? undefined : `the batch came to ${JSON.stringify({ served, left, named: named.length })}, where its two names are retired and it is let go`,
        );
    });
    // The record of the erasure the administrator confirmed, as its runner takes it (personErasureRecord.ts): claimed, its steps written, the
    // stores' asking its Space's upkeep, sent back once from where a reading of the texts stands and written again, her identities' with the
    // generation published, the step of the Spaces waiting for the upkeep and written once its row is gone, as the upkeep's end takes it, ended
    // clearing what names her, let go after its end, and none due after it.
    await run(STEP.erasureRecord, async () => {
        const at = SESSION_AT.getTime() + 60_000;
        const claimed = await claimPersonErasure(db, at, '00000000-0000-4000-8000-000000000253', 60_000);
        if (claimed === null) return 'no erasure to claim';
        const spaces = [{ projectId: PROJECT, clusterId: SPACE }];
        await recordErasureStep(db, claimed, stepsBefore('handles'), stepsBefore('stores'), { handles: { tags: [], erasureKeys: [], pieceKeys: [] } });
        for (const again of [true, false]) {
            await db.transaction(async (tx) => {
                await holdErasure(tx, claimed, stepsBefore('stores'), at + 60_000);
                // Carrying a common table expression beside it, as the stores' transaction carries its change rows' rewrite (storeErasure.ts, erasePersonRows), and none.
                const changes = again ? sql`carried AS (SELECT 1)` : null;
                await recordErasureStep(tx, claimed, stepsBefore('stores'), stepsBefore('texts'), { report: { writes: [] }, upkeep: { roots: [], spaces }, progress: readingOf(EVERY_ROW),
                    changes });
            });
            await keepProgress(db, claimed, stepsBefore('texts'), readingOf(EVERY_ROW), at + 60_000, again ? NOTHING_FOUND : undefined);
            if (again) await rewindPersonErasure(db, claimed, stepsBefore('texts'));
        }
        await recordErasureStep(db, claimed, stepsBefore('texts'), stepsBefore('registry'));
        await recordErasureStep(db, claimed, stepsBefore('registry'), stepsBefore('dictionaries'), { published: 1, recipients: [{ destination: 'gate', day: '2026-10-19', releases: 1 }] });
        await recordErasureStep(db, claimed, stepsBefore('dictionaries'), stepsBefore('lexicons'));
        const waited = !await recordSpacesUpkept(db, claimed);
        await db.execute(sql`DELETE FROM core.upkeep_asks WHERE kind = 'space'`);
        const upkept = await recordSpacesUpkept(db, claimed);
        await recordErasureStep(db, claimed, stepsBefore('forget'), stepsBefore('record'));
        await endPersonErasure(db, claimed, at, { identities: 1 });
        await releasePersonErasure(db, claimed, 'unknown', at);
        const due = await nextPersonErasureDue(db);
        const [record] = await db.execute<{ step: number; named: boolean }>(sql`SELECT step, identity IS NOT NULL OR identities IS NOT NULL AS named
            FROM core.person_erasures WHERE project_id = ${PROJECT} AND erasure_id = ${claimed.erasureId}`);
        return first(waited && upkept && due === null && record?.step === ERASURE_STEPS.length && record.named === false ? undefined
            : `the record ended ${JSON.stringify({ waited, upkept, due, record })}`);
    });
    // An app's end user deleted by its key, and what she wrote purged by the worker (endUsers.ts, deletions.ts, purgeEndUserStep): read with the key,
    // marked under it read again, marked again writing nothing; a step of hers put off on her row, its pause already past; her requests' part, her row.
    await run(STEP.endUserDeletion, async () => {
        const read = await readEndUserDeletion(db, keyProof, END_USER);
        const marked = await markEndUserDeleted(db, keyProof, PROJECT, END_USER, 'core_deletions');
        const again = await markEndUserDeleted(db, keyProof, PROJECT, END_USER, 'core_deletions');
        const gone = await readEndUserDeletion(db, keyProof, END_USER);
        const due = () => Date.now() + END_USER_KEPT_MS + 60_000;
        await putOffPurge(db, new PurgeStepFailure({ projectId: PROJECT, spaceId: null, endUserId: END_USER }, 0, true, new DeletionFailure('55P03')), Date.now() - 1);
        const [off] = await db.execute<{ attempts: number }>(sql`SELECT purge_attempts AS attempts FROM core.end_users WHERE end_user_id = ${END_USER}`);
        const next = (await nextDeletionDue(db, END_USER_KEPT_MS)).endUsers;
        const steps: Array<string | null> = [];
        for (let step = await purgeEndUserStep(db, due(), INGEST_QUEUE_BATCH, END_USER_KEPT_MS); step !== null; step = await purgeEndUserStep(db, due(), INGEST_QUEUE_BATCH, END_USER_KEPT_MS)) steps.push(step.deleted);
        await db.execute(sql`DELETE FROM core.upkeep_asks`);
        return first(
            read.key !== null && read.minted && marked.admitted && marked.deleted && again.admitted && !again.deleted && gone.key !== null && !gone.minted ? undefined
                : `the end user's deletion answered ${JSON.stringify([read, marked, again, gone])}`,
            off?.attempts === 1 && next !== null && steps.at(-1) === 'end_user' && steps.includes('person_requests') ? undefined
                : `the end user's purge came to ${JSON.stringify([off, next, steps])}, where her requests lose her and her row goes last`,
        );
    });
    // A person's erasure by her account, as the role (accountErasure.ts, writerRows.ts): one who left the project, with a row of every part but a
    // record of no document, whose part runs and takes none, her turns naming an identity, which their parts add to the day's batch; confirmed in its
    // two forms more; its step run as the runner runs it, both passes.
    await run(STEP.accountErasure, async () => {
        const adminProof = { tokenHash: bearerSecretHash(LEAVER_BEARER), at: SESSION_AT.getTime() + 1_000, thumbprint: KEY_THUMBPRINT };
        await sessions.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'admin', key: SESSION_KEY, tokenHash: adminProof.tokenHash, createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000) }));
        await db.execute(sql`INSERT INTO core.users (subject) VALUES (${LEAVER})`);
        await db.execute(sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by, added_at, deleted_at, deleted_by)
            VALUES (${PROJECT}, ${SPACE}, ${LEAVER}, ${SUBJECT}, now(), now(), ${SUBJECT})`);
        // Two documents, the first with a type of its own nobody uses, which its deletion withdraws; another type of hers, its document gone already.
        await db.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
            VALUES (${PROJECT}, ${SPACE}, ${`doc_${'1e'.repeat(16)}`}, 'subject', ${LEAVER}, ${`pdf_${'1e'.repeat(8)}`}, 1), (${PROJECT}, ${SPACE}, ${`doc_${'1f'.repeat(16)}`}, 'subject', ${LEAVER}, ${`pdf_${'1f'.repeat(8)}`}, 1)`);
        // Their change rows, the first published to its Space, which her rows' part keeps under an owner that names no one, the second deleted.
        await db.execute(sql`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, space_publication, version, stage, change, changes, source,
                speaker, version_at)
            SELECT ${PROJECT}, ${SPACE}, d.id, 'subject', ${leaverOwner}, CASE WHEN d.published THEN pg_catalog.jsonb_build_object('version', 1, 'audience', 'space',
                'projectId', ${PROJECT}::text, 'clusterId', ${SPACE}::text, 'ownerId', ${leaverOwner}::text, 'memoryId', d.id, 'sourceDigest', ${'1e'.repeat(32)}::text) END,
                1, 3, 'stage', 3, 'document', 'person', pg_catalog.now()
            FROM (VALUES (${`doc_${'1e'.repeat(16)}`}, true), (${`doc_${'1f'.repeat(16)}`}, false)) AS d(id, published)`);
        await db.execute(sql`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order)
            VALUES (${PROJECT}, ${SPACE}, ${'1e'.repeat(16)}, 'subject', ${LEAVER}, 'memory', 1)`);
        await db.execute(sql`INSERT INTO core.person_requests (project_id, request_id, kind, owner_kind, owner_id, asked_at) VALUES (${PROJECT}, ${`req_${'1e'.repeat(12)}`}, 'account', 'subject', ${LEAVER}, now())`);
        await db.execute(sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, personal_values, succession, subject, created_by_kind, created_by,
                created_by_document, created_by_class)
            SELECT ${PROJECT}, t.name, 1, 'auto', 'A type a leaver made.', ${JSON.stringify([{ name: 'label', type: 'string', description: 'Its label.', required: false }])}::jsonb, '[]'::jsonb,
                '[]'::jsonb, 'each', '[]'::jsonb, 'subject', ${LEAVER}, t.document, 'person' FROM (VALUES ('leavers_own', ${`doc_${'1e'.repeat(16)}`}), ('leavers_left', ${`doc_${'10'.repeat(16)}`})) AS t(name, document)`);
        // A conversation of hers with a turn under a write of its own, and in the subject's a turn she sent with its answer.
        for (const [of, ns] of [[LEAVER, '1e'.repeat(8)], [SUBJECT, '1f'.repeat(8)]] as const) {
            const thread = `conv_${ns.slice(0, 2).repeat(12)}`;
            await db.execute(sql`INSERT INTO core.conversations (project_id, cluster_id, conversation_id, actor_kind, actor_id, owner_kind, owner_id, creation_key_digest, creation_fingerprint,
                private, off_record, last_position) VALUES (${PROJECT}, ${SPACE}, ${thread}, 'subject', ${of}, 'subject', ${of}, ${ns.repeat(4)}, ${ns.repeat(4)}, false, false, 2)`);
            await db.transaction(async (tx) => {
                await tx.execute(sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${PROJECT}, ${ns}, 'message', ${SPACE}, ${ns.repeat(2)}, 'gate')`);
                await tx.execute(sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, speaker, actor_kind, actor_id, idempotency_key_digest,
                    request_fingerprint, shown, text, tags, tier3_ns) VALUES (${PROJECT}, ${SPACE}, ${thread}, 1, 'turn', ${ns.repeat(2)}, 'person', 'subject', ${LEAVER}, ${ns.repeat(4)},
                    ${ns.repeat(4)}, '[]'::jsonb, ${`A leaver asks of [PERSON_${ns}].`}, ARRAY[${`[PERSON_${ns}]`}]::text[], ${ns})`);
                await tx.execute(sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, text, answer)
                    VALUES (${PROJECT}, ${SPACE}, ${thread}, 2, 'answer', ${`8${ns.repeat(2).slice(1)}`}, 'Answered.', '{"member": {"text": "Answered."}}'::jsonb)`);
            });
        }
        await sessions.forSubject(LEAVER, 'mint', (tx) => tx.insert({
            use: 'data', key: SESSION_KEY, tokenHash: hostSecret('leavers-session'), createdAt: SESSION_AT, expiresAt: new Date(SESSION_AT.getTime() + 900_000),
        }));
        const at = adminProof.at;
        const confirmation = { projectId: PROJECT, erasureId: `era_${'1e'.repeat(16)}`, account: LEAVER, at, operation: { keyDigest: '1e'.repeat(32), fingerprint: '1f'.repeat(32) } };
        const beside = await confirmErasure(db, adminProof, { ...confirmation, identity: 'fe'.repeat(8), generation: 0, identities: ['fe'.repeat(8)], unlinked: ['fe'.repeat(8)] }, TEST_CHANGE_OWNERS);
        const confirmed = await confirmErasure(db, adminProof, { ...confirmation, identity: null }, TEST_CHANGE_OWNERS);
        const claimed = await claimPersonErasure(db, at, '00000000-0000-4000-8000-000000000254', 600_000);
        if (claimed === null) return `no erasure of an account to claim: ${JSON.stringify({ beside, confirmed })}`;
        const closed = await closeAccount(db, claimed, LEAVER, () => at);
        const writer = writerOf(PROJECT, { kind: 'subject', id: LEAVER }, TEST_CHANGE_OWNERS);
        const parts = { rows: INGEST_QUEUE_BATCH, leaseMs: 600_000, now: () => at, signal: new AbortController().signal };
        await takeAccountRows(db, claimed, writer, parts);
        const again = await closeAccountAgain(db, claimed, LEAVER, () => at);
        const none = await db.transaction(async (tx) => {
            let rows = 0;
            for (const part of ['memories', 'ingest_jobs'] as const) rows += await WRITER_PARTS[part]!.take(tx, writer, at, INGEST_QUEUE_BATCH);
            return rows;
        });
        const over = await attemptsOver(db, LEAVER, closed.at, { drainMs: 1_000, requestMs: 1_000, clocksMs: 1_000 });
        const readers = { longestMs: 1_000, clocksMs: 1_000 };
        const read = await sessionsReadUntil(db, LEAVER, again?.at ?? closed.at, readers);
        await endAccount(db, LEAVER, again?.epoch ?? -1, read, readers);
        await recordErasureStep(db, claimed, stepsBefore('account'), stepsBefore('lexicons'));
        const upkept = await recordSpacesUpkept(db, claimed);
        await recordErasureStep(db, claimed, stepsBefore('forget'), stepsBefore('record'));
        await endPersonErasure(db, claimed, at, { identities: 0 });
        const left = await readWriterLeft(db, writer);
        const [end] = await db.execute<{ signIns: number; documents: number; types: number; threads: number; tombstones: string[] | null }>(sql`SELECT
            (SELECT pg_catalog.count(*) FROM core.conversations WHERE conversation_id IN (${`conv_${'1e'.repeat(12)}`}, ${`conv_${'1f'.repeat(12)}`}))::pg_catalog.int4
                + 10 * (SELECT pg_catalog.count(*) FROM core.conversation_messages WHERE conversation_id IN (${`conv_${'1e'.repeat(12)}`}, ${`conv_${'1f'.repeat(12)}`}))::pg_catalog.int4 AS threads,
            (SELECT pg_catalog.count(*)::pg_catalog.int4 FROM (
                SELECT 1 FROM core.logout_epochs WHERE subject = ${LEAVER} UNION ALL SELECT 1 FROM core.authentication_sessions WHERE subject = ${LEAVER}) AS hers) AS "signIns",
            (SELECT (outcome ->> 'accountDocuments')::pg_catalog.int4 FROM core.person_erasures WHERE erasure_id = ${confirmation.erasureId}) AS documents,
            (SELECT pg_catalog.count(*)::pg_catalog.int4 FROM core.record_types WHERE project_id = ${PROJECT} AND type_name LIKE 'leavers%' AND created_by IS NULL) AS types,
            (SELECT pg_catalog.array_agg(c.document_id || ':' || c.change ORDER BY c.document_id) FROM core.document_changes c
                WHERE c.project_id = ${PROJECT} AND c.document_id IN (${`doc_${'1e'.repeat(16)}`}, ${`doc_${'1f'.repeat(16)}`}) AND c.owner_id <> ${leaverOwner}) AS tombstones`);
        await db.execute(sql`DELETE FROM core.record_types WHERE project_id = ${PROJECT} AND type_name LIKE 'leavers%'`);
        await db.execute(sql`DELETE FROM core.document_changes WHERE project_id = ${PROJECT} AND document_id IN (${`doc_${'1e'.repeat(16)}`}, ${`doc_${'1f'.repeat(16)}`})`);
        await db.execute(sql`DELETE FROM core.conversations WHERE project_id = ${PROJECT} AND conversation_id = ${`conv_${'1f'.repeat(12)}`}`);
        const loggedOut = await sessions.revoke(adminProof);
        return first(
            loggedOut.revoked ? undefined : `the account's erasure's session was not logged out: ${JSON.stringify(loggedOut)}`,
            beside.refused === 'identity_not_found' && confirmed.created === confirmation.erasureId ? undefined : `the confirmations answered ${JSON.stringify({ beside, confirmed })}`,
            closed.epoch !== null && again !== null && upkept && over >= closed.at + 2_000 && read > over && none === 0 && left === null
                && end?.signIns === 0 && end.documents === 2 && end.types === 1 && end.threads === 1
                && JSON.stringify(end.tombstones) === JSON.stringify([`doc_${'1e'.repeat(16)}:deleted`]) ? undefined
                : `the account's step came to ${JSON.stringify({ closed, again, over, read, none, upkept, left, end })}`,
        );
    });
    // A project's identity step as its runner takes it (identitySteps.ts): asked as a first stage asks, claimed, read, its lease counted again
    // with its mark, as a runner does before a part, and its mark read again, as one does for a part refused, a slice kept and its generation
    // published, asked again by a runner started on another runtime, the step let go after a failure, and the next one due; and, a deletion's
    // ask served, the generations from before its publication gone.
    await run(STEP.identityStep, async () => {
        // Past every ask before it: an erasure's is at the database's own instant.
        const at = Date.now() + 120_000;
        const asked = askedStep(PROJECT, at);
        await db.execute(sql`WITH ${asked.cte} SELECT ${asked.told} AS told`);
        const claim = await claimIdentityStep(db, at, 60_000);
        if (claim === null) return 'no step to claim';
        const read = await readStepInputs(db, PROJECT);
        const leased = await leaseAgain(db, claim, read.mark, at, 60_000);
        const overtaken = await markMovedSince(db, PROJECT, read.mark);
        const sealed = Buffer.alloc(93, 1).toString('base64url');
        const row = (n: number) => ({ key: String(n).repeat(64), sealed });
        const answer = {
            fingerprint: 'f'.repeat(64), keys: [row(1)], judgments: [row(2)], proposals: [row(3)],
            stale: { keys: [row(1).key], judgments: [], proposals: [] }, publication: { links: [], state: sealed, names: [] },
            counts: { pages: 0, nodes: 0, candidates: 0, proposed: 0, pairs: 0, closure: 0, rounds: 1, passes: 0, cached: 0, modelMs: 0, pagesUnread: 0 },
        };
        // A slice past its budget first, put back with its reading, and the step taken again for the slice that reads it and publishes.
        const resumed = await writeSlice(db, claim, read, { ...answer, publication: null }, at);
        const next = await claimIdentityStep(db, at, 60_000);
        if (next === null || next.reading === null) return `the step resumed was not taken again with its reading: ${JSON.stringify({ resumed, next })}`;
        const written = await writeSlice(db, next, await readStepInputs(db, PROJECT, next.reading), answer, at);
        const woken = await askStepsOfOtherRuntimes(db, 'e'.repeat(64), at);
        const again = await db.execute(sql`WITH ${askedStep(PROJECT, at).cte} SELECT ${askedStep(PROJECT, at).told} AS told`);
        const taken = await claimIdentityStep(db, at, 60_000);
        if (taken !== null) await releaseStep(db, taken, 'unknown', at, 1_000);
        const due = await nextStepDue(db, () => at);
        // A deletion's ask served, its publication an hour old by hand: the generations before it gone, and no more owed.
        await db.execute(sql`WITH ${askedStep(PROJECT, at, { deletion: true }).cte} SELECT 1 AS asked`);
        await db.execute(sql`UPDATE core.identity_steps SET served = requested WHERE project_id = ${PROJECT}`);
        await db.execute(sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${PROJECT}`);
        const retired = [await retireGenerations(db), await retireGenerations(db)];
        const [{ kept }] = await db.execute<{ kept: number }>(sql`SELECT pg_catalog.count(*)::pg_catalog.int4 AS kept FROM core.identity_generations WHERE project_id = ${PROJECT}`);
        await db.execute(sql`DELETE FROM core.upkeep_asks`);
        return first(leased === 'held' && !overtaken && resumed.outcome === 'resumed' && written.outcome === 'published' && woken >= 1 && again.length === 1 && taken !== null
            && due === at + 1_000 ? undefined : `the step came to ${JSON.stringify({ leased, overtaken, resumed, written, woken, taken, due })}`,
        retired[0] === true && retired[1] === false && kept === 1 ? undefined : `the generations before a deletion came to ${JSON.stringify({ retired, kept })}`);
    });
    // A Space of the project with a document, a record of no document, a member and a name's one value, marked deleted, and the worker's
    // deletion of it in steps (deletions.ts, purgeSpaceStep): the document locked and deleted, the types it may leave with no user read and
    // locked, none here; the record; the value, its name kept; the member; its row, its upkeep asked; the name checked again (checkKept). Last but
    // the cleanup: a control that takes the memories' SELECT refuses the claim's read, and the Space it leaves marked is the cleanup's.
    await run(STEP.spaceTypes, async () => {
        await db.execute(sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, created_by, creation_key_digest, creation_fingerprint)
                             VALUES (${PROJECT}, ${TYPED_SPACE}, 'Typed', ${SUBJECT}, ${'79'.repeat(32)}, ${'7a'.repeat(32)})`);
        await db.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
                             VALUES (${PROJECT}, ${TYPED_SPACE}, ${TYPED_DOCUMENT}, 'subject', ${SUBJECT}, ${`pdf_${'78'.repeat(8)}`}, 1)`);
        await db.execute(reservedWrite(TYPED_WRITE, TYPED_SPACE, '7b'.repeat(16)));
        await db.execute(sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, tier3_ns)
                             VALUES (${PROJECT}, ${TYPED_SPACE}, ${'7b'.repeat(16)}, 'subject', ${SUBJECT}, 'generic', ${TYPED_WRITE})`);
        await db.execute(sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, ${TYPED_SPACE}, ${SUBJECT}, ${SUBJECT})`);
        await db.execute(sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
                             VALUES (${PROJECT}, ${TYPED_NAME}, 'name', 'PERSON', ${TYPED_NAME.repeat(4)})`);
        await db.execute(sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
                             VALUES (${PROJECT}, ${TYPED_SPACE}, ${TYPED_NAME}, pg_catalog.decode(${Buffer.from(blob(0)).toString('hex')}, 'hex'))`);
        await db.execute(sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PROJECT} AND cluster_id = ${TYPED_SPACE}`);
        const purged = await purgeDeletedSpace(db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS);
        const kept = await db.execute(sql`SELECT 1 FROM core.entity_canonicals WHERE project_id = ${PROJECT} AND entity_id = ${TYPED_NAME} AND sealed IS NOT NULL`);
        // Its purge counted among the deletions of the project's texts: the project owed a check, put off once, then the name it kept checked again, no text
        // keying it, and kept keyless, the check done; none owed after.
        let owed = await owedKeptCheck(db, '', Date.now());
        while (owed !== null && owed.projectId !== PROJECT) owed = await owedKeptCheck(db, owed.projectId, Date.now());
        if (owed !== null) await putOffKeptCheck(db, owed.projectId, Date.now());
        const checked = owed === null ? [] : [await checkKept(db, keptBy(() => ({ identities: [] })), owed), await checkKept(db, KEEPS, owed)];
        const keyless = await db.execute(sql`SELECT 1 FROM core.entity_canonicals WHERE project_id = ${PROJECT} AND entity_id = ${TYPED_NAME} AND sealed IS NULL`);
        const owing = await db.execute(sql`SELECT 1 FROM core.identity_steps WHERE project_id = ${PROJECT} AND kept_owed`);
        await db.execute(sql`DELETE FROM core.upkeep_asks`);
        return purged?.spaceId === TYPED_SPACE && kept.length === 1 && checked[0]?.gone === 1 && checked[1]?.checked === 0 && keyless.length === 1 && owing.length === 0 ? undefined
            : `the worker's deletion answered ${JSON.stringify({ purged, kept: kept.length, owed, checked, keyless: keyless.length, owing: owing.length })}`;
    });
    await run(STEP.cleanup, async () => {
        // Every DELETE runs whatever the one before it did: a control that takes a privilege away refuses one of them, and the rows
        // the others remove would otherwise be left for the next run. The Space takes its memberships and its records with it, the
        // project its grants, its app and its wraps, and the app its key, the deletions' project too where a control refused its steps;
        // a release's lines and a deletion's, which a project's deletion leaves, go by its id; the sessions by their subject, an edge
        // credential's mother taking its children, the families by theirs.
        let refused: unknown;
        for (const statement of [
            sql`DELETE FROM core.clusters WHERE project_id = ${PROJECT}`,
            sql`DELETE FROM core.projects WHERE project_id = ${PROJECT}`,
            sql`DELETE FROM core.projects WHERE project_id = ${GONE_PROJECT}`,
            sql`DELETE FROM core.release_audits WHERE project_ref = ${PROJECT}`,
            sql`DELETE FROM core.deletion_audits WHERE project_ref IN (${PROJECT}, ${GONE_PROJECT})`,
            sql`DELETE FROM core.users WHERE subject = ${SUBJECT}`,
            sql`DELETE FROM core.users WHERE subject IN (${SECOND_SUBJECT}, ${PERSON}, ${LEAVER})`,
            sql`DELETE FROM core.authentication_sessions WHERE subject IN (${SUBJECT}, ${LEAVER})`,
            sql`DELETE FROM core.authentication_barriers WHERE subject = ${SUBJECT}`,
            sql`DELETE FROM core.authentication_sessions WHERE subject = ${EDGE_SUBJECT}`,
            sql`DELETE FROM core.oauth_refresh_families WHERE subject = ${EDGE_SUBJECT}`,
            sql`DELETE FROM core.authentication_sessions WHERE subject = ${HOST_SUBJECT}`,
            sql`DELETE FROM core.oauth_refresh_families WHERE subject = ${HOST_SUBJECT}`,
            sql`DELETE FROM core.oauth_codes WHERE subject = ${HOST_SUBJECT}`,
            sql`DELETE FROM core.oauth_authorizations WHERE client_id = ${HOST_CLIENT.clientId}`,
            sql`DELETE FROM core.logout_epochs WHERE subject IN (${SUBJECT}, ${EDGE_SUBJECT}, ${HOST_SUBJECT}, ${LEAVER})`,
            sql`DELETE FROM core.logout_clock`,
        ]) {
            try {
                await db.execute(statement);
            } catch (error) {
                refused ??= error;
            }
        }
        if (refused !== undefined) throw refused;
        const [left] = await db.execute<{ rows: number }>(sql`SELECT (SELECT count(*) FROM core.memories)
            + (SELECT count(*) FROM core.ingest_jobs) + (SELECT count(*) FROM core.clusters)
            + (SELECT count(*) FROM core.cluster_members)
            + (SELECT count(*) FROM core.project_admins) + (SELECT count(*) FROM core.projects) + (SELECT count(*) FROM core.users)
            + (SELECT count(*) FROM core.authentication_sessions) + (SELECT count(*) FROM core.authentication_barriers) + (SELECT count(*) FROM core.oauth_refresh_families)
            + (SELECT count(*) FROM core.oauth_refresh_tokens) + (SELECT count(*) FROM core.oauth_codes) + (SELECT count(*) FROM core.oauth_authorizations)
            + (SELECT count(*) FROM core.logout_epochs) + (SELECT count(*) FROM core.logout_clock)
            + (SELECT count(*) FROM core.apps) + (SELECT count(*) FROM core.api_keys) + (SELECT count(*) FROM core.end_users) + (SELECT count(*) FROM core.enclave_wraps)
            + (SELECT count(*) FROM core.person_requests) + (SELECT count(*) FROM core.deletion_audits)
            + (SELECT count(*) FROM core.entity_identity) + (SELECT count(*) FROM core.entity_values) + (SELECT count(*) FROM core.tier3_namespaces)
            + (SELECT count(*) FROM core.family_tier3_dictionaries)
            + (SELECT count(*) FROM core.documents) + (SELECT count(*) FROM core.passages) + (SELECT count(*) FROM core.table_lines)
            + (SELECT count(*) FROM core.written_as_one) + (SELECT count(*) FROM core.record_participants) + (SELECT count(*) FROM core.record_types)
            + (SELECT count(*) FROM core.erasure_marks)
            + (SELECT count(*) FROM core.identity_generations) + (SELECT count(*) FROM core.identity_roots)
            + (SELECT count(*) FROM core.identity_vetoes) + (SELECT count(*) FROM core.identity_links) + (SELECT count(*) FROM core.closing_grants) AS rows`);
        return Number(left.rows) === 0 ? undefined : `${String(left.rows)} row(s) are left in the tables the steps wrote to`;
    });
    return report;
}

/** The steps, run as the URL's user, on the URL's database: what the report line holds. */
/** The masker's computations of the classes and of an erasure's rows, in the gate's process (tools/identity/testing/classesMasker.ts). */
const GATE_MASKER = classesMasker();

export async function serviceRole(url: string): Promise<Step[]> {
    const role = decodeURIComponent(new URL(url).username);
    const { db, close } = connectDatabase(url, { max: 1 });
    try {
        return await steps(db, role, () => connectDatabase(url, { max: 1 }));
    } finally {
        await close();
    }
}

// Run as a script, not when imported (tools/script.ts says why the paths are compared real).
if (invokedAsScript(import.meta.filename)) {
    const url = process.env[SERVICE_URL_VARIABLE];
    if (url === undefined || url === '') {
        process.stderr.write(`service-role: no ${SERVICE_URL_VARIABLE}: tools/db/check.ts starts this with the role's URL\n`);
        process.exit(2);
    }
    process.stdout.write(`${JSON.stringify({ [REPORT_TAG]: await serviceRole(url) })}\n`);
}
