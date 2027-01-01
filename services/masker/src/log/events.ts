// The masker's own table of events, on the central logger's contract (packages/kernel-contract/src/logger.ts): a line holds what its kinds
// let it hold, ids the masker itself mints or an audit line's the core handed it, closed codes, counts and durations, and no line holds
// content. Never a span, a surface, a value, a canonical, a tag, a namespace, a key, a wrap, F; a request's trace id is the core's,
// carried on the internal channel and held to the contract's grammar by the writer, refused and counted past it. A call's counts, the
// start's line and the sweep's counts say what the masker did, never what it read.
//
// One writer for both services (packages/line-writer). The core's table is its own (services/core/src/log/events.ts): what each process
// logs is the process's, and neither reaches the other.

import { COUNT, DURATION, code, id, type EventTable } from '../../../../packages/kernel-contract/src/index.ts';
import { ENVS, USES } from '../../../../packages/anchor/src/index.ts';
import { OWNED_FAILURES } from '../../../../packages/line-writer/src/index.ts';
import { MASKER_REFUSALS, RELEASED_TAGS_MOST, RELEASE_DESTINATION } from '../../../../packages/masker-wire/src/index.ts';
import { FILE_REASONS } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { PAYLOAD_PLACES } from '../../../../packages/surface/src/payloadForms.ts';
import { PROBLEMS } from '../../../../packages/surface/src/problems.ts';

/** A name's tag, as a release's line gives it. */
const TAG_OF_A_NAME = String.raw`\[(?:PERSON|ORGANIZATION|LOCATION)_[0-9a-f]{16}\]`;

/** The calls of the internal channel, as a line names them; no_route for a path none serves. */
export const CALLS = Object.freeze([
    'ingest_mask', 'ingest_fingerprint', 'epoch_reseal', 'key_mint', 'derived_mask', 'type_mask', 'question_mask', 'turn_mask', 'turn_fingerprint', 'compute', 'tool_mask', 'plan_compute', 'reply_render',
    'erasure_keep', 'erasure_keep_part', 'erasure_handles',
    'erasure_rewrite', 'erasure_others', 'erasure_reseal', 'erasure_forget', 'identity_stage', 'identity_step', 'identity_classes', 'identity_archives', 'identity_unlinked',
    'identity_runtime', 'identity_list', 'completion', 'release_admit', 'release', 'no_route',
] as const);
export type CallName = (typeof CALLS)[number];

/** Why a call was answered with no refusal of the closed set: a failure of the channel, to the core. A deadline is a refusal, deadline_passed. */
export const CALL_FAILURES = Object.freeze(['not_found', 'method_not_allowed', 'unsupported_media_type', 'body_too_large', 'malformed_call', 'stopped', 'internal'] as const);
export type CallFailure = (typeof CALL_FAILURES)[number];

/** Why a start was refused: the start's check's, the secret store's, this server's own; a file a setting names, by the file, its reason the line's. */
export const START_REFUSALS = Object.freeze([
    'masker_key_uncertified', 'secrets_malformed', 'secrets_kid_mismatch', 'process_zone', 'configuration', 'anchor_refused', 'ner_socket_refused',
    'judge_socket_refused', 'listen_failed', 'internal', 'edge_documents_unreadable', 'secrets_file_refused', 'tls_cert_refused', 'tls_key_refused',
    'tls_ca_refused', 'edge_tls_cert_refused', 'edge_tls_key_refused', 'model_settings', 'model_key_refused', 'release_settings', 'release_key_refused',
] as const);

/** The edge's routes, as a line names them (services/masker/src/edge/): its operations, the hosted MCP, and none for a path no route has. */
export const EDGE_ROUTES = Object.freeze([
    'edge_ingest', 'edge_job', 'edge_spaces', 'edge_search', 'edge_identities', 'edge_surface', 'edge_resource_metadata', 'edge_mcp', 'no_route',
] as const);
export type EdgeRoute = (typeof EDGE_ROUTES)[number];

/** The problem codes an edge's answer may say, the table's own: a line holds the code of a refusal, never its body. */
const PROBLEM_CODES = Object.freeze(Object.keys(PROBLEMS));

/**
 * What an edge's line names behind its answer: a refusal of the channel's the masking met, or the edge's own -- the core refusing the
 * enqueue's or the search's ticket or its peer, a failure of the channel the edge answers 503; or giving a hosted MCP's call, whose host has no key
 * to change, another request's job under the key drawn of it, 503 too (edge/work.ts).
 */
export const EDGE_REFUSALS = Object.freeze([...MASKER_REFUSALS, 'enqueue_unauthorized', 'search_unauthorized', 'idempotency_key_reused'] as const);

export type StartRefusal = (typeof START_REFUSALS)[number];

/** What MaskerKeyUncertified names of a certificate: the anchor's codes, and the start's own three. */
export const CERTIFICATE_REASONS = Object.freeze([
    'no_certificate', 'no_key_in_service', 'signer_not_in_service', 'anchor_malformed', 'anchor_root_unknown', 'anchor_root_revoked', 'anchor_signature_invalid', 'anchor_env_mismatch', 'anchor_use_mismatch', 'anchor_not_yet_valid', 'anchor_expired', 'anchor_kid_mismatch', 'anchor_rollback', 'reply_signing_key_unknown',
] as const);

/** An audit line's id the core wrote for a request released to be rendered in clear, a UUID it minted: what ties a failure to its line. */
const AUDIT_LINE = id(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** A release's tags, each a name's of the strict grammar, apart by a space: what its marked names were shown in place of, never a name. */
const RELEASED_TAGS = id(new RegExp(`^${TAG_OF_A_NAME}(?: ${TAG_OF_A_NAME}){0,${RELEASED_TAGS_MOST - 1}}$`));
/** A model's name as its settings may give one (packages/model-client, MODEL_NAME): a provider's word, never a secret. */
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,127}$/;

/** A kid of a key the masker holds: the RFC 7638 thumbprint, or a symmetric key's HMAC, 43 characters. Public, and the masker's. */
const KID = id(/^[A-Za-z0-9_-]{43}$/);
const CERTIFICATE = Object.freeze({ use: code(USES), kid: KID, reason: code(CERTIFICATE_REASONS) });

export const MASKER_EVENTS = Object.freeze({
    /** The server's listener is up: the environment its keys are certified for, and the port it took. */
    masker_started: Object.freeze({ env: code(ENVS), port: COUNT }),
    /**
     * A start refused: why, for a key the start's check refused its use, its kid and the verifier's code, and for a file the judgment's
     * reason. A model's setting, by its name and the client's reason, widens it where the composition writes it (server/compose.ts).
     */
    masker_start_refused: Object.freeze({ refusal: code(START_REFUSALS), ...CERTIFICATE, reason: code([...CERTIFICATE_REASONS, ...FILE_REASONS]) }),
    /** A certificate failed its check on the schedule: the server takes no call from here on. */
    masker_certificates_failed: Object.freeze(CERTIFICATE),
    /** The server stopped: the signal it was told to, or the certificates. */
    masker_stopped: Object.freeze({ why: code(['terminated', 'certificates_failed'] as const), durationMs: DURATION }),
    /** The process failed past every catch, or its stdout's reader went: why, never an error's text (packages/line-writer, ownTheEnd). */
    masker_failed: Object.freeze({ why: code(OWNED_FAILURES) }),
    /** A connection no certificate of the core's stood behind: refused or closed before any call, and how many so far. */
    masker_peer_refused: Object.freeze({ why: code(['handshake', 'not_the_core'] as const), peers: COUNT }),
    /** The cache's sweep, each minute: what it dropped, how many wraps were opened for real and how many the cache answered. */
    masker_keys_swept: Object.freeze({ dropped: COUNT, opened: COUNT, cached: COUNT }),
    /** A call answered: which, its status, the budget it was given, its refusal, and the place of a payload off its form, or its failure, how long, and what its masking counted. */
    masker_call_answered: Object.freeze({
        call: code(CALLS), status: COUNT, durationMs: DURATION, budgetMs: DURATION, refusal: code(MASKER_REFUSALS), place: code(PAYLOAD_PLACES), failure: code(CALL_FAILURES),
        identities: COUNT, tier3: COUNT, forms: COUNT, pieces: COUNT, proposed: COUNT, known: COUNT, redactedLarge: COUNT, residue: COUNT, emptyCanonical: COUNT,
        // The keys of the names in clear and the personal values, counted, never a key; the second reading's texts, and those its session's cache answered not.
        erasureKeys: COUNT, pieceKeys: COUNT, personalValues: COUNT, secondTexts: COUNT, secondSent: COUNT,
        // A derived text's masking (services/masker/src/calls/derivedMask.ts, DerivedMaskCounts), and a type's (calls/typeMask.ts) by the same names:
        // what it read, and what each rule decided.
        texts: COUNT, identifierNames: COUNT, sourceWrites: COUNT, sourceForms: COUNT, keptTags: COUNT, inventedTags: COUNT, nameForms: COUNT, namePieces: COUNT,
        sourceClear: COUNT, newTags: COUNT, maskedIdentifiers: COUNT, clearIdentifiers: COUNT, alone: COUNT, partIdentities: COUNT,
        // A question's masking (services/masker/src/calls/questionMask.ts, QuestionMaskCounts): its readings, what the reconciliation dropped and
        // kept and by which rule, the writings that took a tag the stores hold, the vocabulary's size; a write's entries too.
        readings: COUNT, masked: COUNT, droppedValueWords: COUNT, droppedSurface: COUNT, keptHeld: COUNT, keptSplit: COUNT, keptNested: COUNT, takenHeld: COUNT,
        vocabularyEntries: COUNT, vocabularyKeys: COUNT, vocabularyIds: COUNT,
        // An opened tool's call (services/masker/src/calls/toolMask.ts, ToolMaskCounts): its texts masked, their readings and those masked, by the names above.
        // A computation (services/masker/src/calls/compute.ts, ComputeCounts): its plan's operands and the earlier results it opened, never a value read;
        // a plan's (calls/planCompute.ts), its steps' operands and the steps it computed.
        operands: COUNT, results: COUNT,
        // A rendering (services/masker/src/calls/replyRender.ts, a plan's in planCompute.ts, a list's in identityList.ts): its frame's slots,
        // which the masked result alone fixes, never what each holds.
        slots: COUNT,
        // A step of a person's erasure (services/masker/src/calls/erasure.ts), by the names above where they fit: the stretches a rewrite wrote
        // [REDACTED], the sessions a forgetting ended, the names a keeping kept.
        redacted: COUNT, sessions: COUNT, kept: COUNT,
        // A slice of an identity step (packages/masker-wire/src/identity.ts, IdentityStepCounts), the parts of its inputs or of an erasure's operation held, an operation's classes,
        // an erasure's rows of the archives and the identities unlinked beside her class: what it read, judged and found, and the model's time,
        // never a name, a score or a pair.
        pages: COUNT, nodes: COUNT, candidates: COUNT, pairs: COUNT, closure: COUNT, rounds: COUNT, passes: COUNT, cached: COUNT, modelMs: DURATION,
        pagesUnread: COUNT, links: COUNT, rows: COUNT, parts: COUNT,
        // A completion (services/masker/src/calls/completion.ts, CompletionCounts), by the names above where they fit: the requests its chat
        // model was sent, a refusal's too, a request's handles kept and the values its model wrote that are no data of the user's, as written;
        // a release's admission and a release (calls/releaseCall.ts), the tags its marked names were shown in place of, how many, and the
        // destination and model they went to, never a name nor what the release came to.
        asks: COUNT, handles: COUNT, asWritten: COUNT, released: COUNT, releasedTags: RELEASED_TAGS, destination: id(RELEASE_DESTINATION), model: id(MODEL_NAME),
    }),
    /** A connection's client gone before its answer; a release's tags, how many, its destination and model where its names were sent. */
    masker_call_unanswered: Object.freeze({
        call: code(CALLS), durationMs: DURATION, released: COUNT, releasedTags: RELEASED_TAGS, destination: id(RELEASE_DESTINATION), model: id(MODEL_NAME),
    }),
    /** The edge's listener is up, on its own port. */
    masker_edge_started: Object.freeze({ port: COUNT }),
    /**
     * A request of the edge answered: its route, its status, the problem's code of a refusal, the place of a payload off its form, the masker's
     * own refusal behind it, how many calls it made to the core, how long; and where its rendering in clear failed after the core wrote its audit line, that line's id, which stays.
     * Never its bearer, a digest, its address or its content.
     */
    masker_edge_answered: Object.freeze({
        route: code(EDGE_ROUTES), status: COUNT, problem: code(PROBLEM_CODES), place: code(PAYLOAD_PLACES), refusal: code(EDGE_REFUSALS), coreCalls: COUNT, durationMs: DURATION, released: AUDIT_LINE,
    }),
    /** A request released to be rendered in clear whose answer did not reach its client: its route, the audit line the core wrote, which stays, how long. */
    masker_edge_undelivered: Object.freeze({ route: code(EDGE_ROUTES), released: AUDIT_LINE, durationMs: DURATION }),
} satisfies EventTable);

export type MaskerEvents = typeof MASKER_EVENTS;
