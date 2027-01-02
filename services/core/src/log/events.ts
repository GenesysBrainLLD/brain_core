// The core's events and the closed sets their codes are in: every line the core's two processes write, the API's and the worker's,
// and every field each may hold, by its kind (packages/kernel-contract/src/logger.ts). ONE COPY OF EACH SET: a
// set some module of the repository owns is imported from it -- the read and write gates' refusals, the ingest's rejections, the
// problem table, the declaration's operations, the identity port's refusals of a token, the job's states, the connection codes --,
// and Node's methods are Node's; what no module lists as a set is listed here. WHAT A LINE HOLDS, by construction: ids the server
// mints (LINE_IDS, below, each with its minter), codes from closed sets, counts and durations, and flags -- never a path or a query as
// a request sent it, a header's value -- a client of the product's own is a code and its release's numbers (CALLER) --, a body, a row's
// text, an issue's message, an error's message, a bearer, a key, a subject, an end user, a project's or a Space's id, or an id a client
// mints, which no table below can name: a memory's id passes its grammar and the client mints it. services/core/src/log/events.test.ts
// holds every id field to the list.

import http from 'node:http';
import { TOKEN_REJECTION_REASONS } from '../../../../packages/auth-server/src/index.ts';
import { ENDED_STATEMENTS } from '../../../../packages/db/src/index.ts';
import { COUNT, DURATION, FLAG, code, id, record } from '../../../../packages/kernel-contract/src/index.ts';
import { SPACE_READ_REFUSALS } from '../../../../packages/kernel-authorization/src/index.ts';
import { ABANDON_REASONS, JOB_STATES, PROBLEMS, SURFACE, type ProblemCode } from '../../../../packages/surface/src/index.ts';
import { PAYLOAD_PLACES } from '../../../../packages/surface/src/payloadForms.ts';
import { JOB_ID, KEY_ID } from '../../../../packages/surface/src/schemas/common.ts';
import { CLIENT_NAMES } from '../../../../packages/surface/src/userAgent.ts';
import { DEGRADED_REASONS, MASKER_REFUSALS, QUESTION_WANTS } from '../../../../packages/masker-wire/src/index.ts';
import { OUTCOMES, PROVIDER_CODES } from '../../../../packages/model-client/src/index.ts';
import { PROMPT_DIGEST } from '../answer/prompts.ts';
import { INVALID_REQUEST_REASONS } from '../http/problem.ts';
import { REJECTION_STATUS } from '../ingest/contract.ts';
import { AUTHORIZATION_REFUSALS } from '../oauth/refusals.ts';
import { PROCESSES, PROCESS_FAILURES, SETTING_NAMES, START_REASONS, STOP_SIGNALS } from '../process/names.ts';
import { CONNECTION_FAILURE_CODES } from '../repositories/statementFailures.ts';

/** The planes the declaration names: a listener serves one of them. */
export const PLANES = Object.freeze(Object.keys(SURFACE.planes));

/** Every operation the declaration names, by its operationId, and the code of an answer no route of the plane gave. */
export const OPERATIONS = Object.freeze([...SURFACE.operations.map((operation) => operation.operationId), 'no_route']);

/** The problem table's codes: what every refusal of the core is. */
export const PROBLEM_CODES: readonly ProblemCode[] = Object.freeze(Object.keys(PROBLEMS) as ProblemCode[]);

/**
 * Why a request presents no live credential, the 401's reason and never the wire's (services/core/src/http/answers.ts, `unauthorized`, typed
 * with it): the boundary's and the routes' own, the identity port's refusals of a token, and the mint's -- `subject_not_admitted`,
 * `subject_state_unavailable` and `exchange_abandoned` the exchange's. A reason not listed here does not compile where `unauthorized` is called.
 */
export const UNAUTHORIZED_REASONS = Object.freeze([
    'no_bearer', 'malformed_bearer', 'edge_credential', 'no_live_session', 'no_live_key', 'client_proof_missing', 'client_proof_stale', 'client_proof_invalid', 'rate_limited', 'no_service_identity',
    ...TOKEN_REJECTION_REASONS,
    'subject_not_storable', 'subject_barred', 'subject_not_admitted', 'subject_state_unavailable', 'exchange_abandoned',
    // The logout's epoch: an attempt begun before a kill of its subject -- an exchange, an edge's ingest on its ticket.
    'begun_before_kill',
    // The masked ingest's admission ticket (services/core/src/http/admissionTicket.ts): none, not the core's MAC, past its end, another request's.
    'no_ticket', 'ticket_forged', 'ticket_expired', 'ticket_scope',
] as const);
export type UnauthorizedReason = typeof UNAUTHORIZED_REASONS[number];

/**
 * A refusal's own reason, the outcome's `refusal`: a problem's code, the read gate's, the ingest's, the admission's, every reason an
 * invalid_request names (services/core/src/http/problem.ts), the authorization server's (services/core/src/oauth/refusals.ts), and the
 * masker's closed set: the masker's line says it under the same trace id, and the core's too, so that an alarm is read off one process's lines.
 */
export const REFUSALS = Object.freeze([...new Set<string>([
    ...PROBLEM_CODES, ...SPACE_READ_REFUSALS, ...Object.keys(REJECTION_STATUS), ...MASKER_REFUSALS, ...INVALID_REQUEST_REASONS, ...AUTHORIZATION_REFUSALS,
    'malformed_end_user', 'no_incarnation', 'tier3_namespace_taken', 'no_space', 'lineage_moved',
])]);

/**
 * The names of the errors the product throws, and of the ones it meets: JavaScript's, the platform's, the driver's and
 * the ORM's; and, for a throw of no error, its type. services/core/src/log/events.test.ts holds every name the product's
 * code gives an error to this list.
 */
export const ERROR_NAMES = Object.freeze([
    'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError', 'AbortError', 'TimeoutError',
    'PostgresError', 'DrizzleError',
    'AdministrationReadFailure', 'AdmissionRefused', 'AnchorRefused', 'ApiKeyStoreFailure', 'AppStoreFailure', 'AuthorizationStoreFailure', 'ClassesRefused', 'ConversationStoreFailure', 'FactRefused', 'IdentityInputsFailure', 'IdentityListFailure', 'ServiceTokenUnavailable', 'SignInRefused', 'UserStateUnavailable', 'CertificatesRefused', 'CreationFailure', 'DeletionFailure', 'PurgeStepFailure', 'DelegationStoreFailure', 'EndUserStoreFailure', 'PersonRequestFailure', 'DiscoveryReadFailure', 'KillerRolledBack', 'KillerWithoutExclusiveLock', 'MaskedEnqueueFailure', 'MaskerUnavailable', 'MaskerRefused', 'ResealWrapsMissing', 'AuthServerConfigurationError', 'DeadlineExceeded', 'DeclarationRefused', 'EdgeCredentialReadFailure',
    'EmbeddingTimedOut', 'EnclaveWrapStoreFailure', 'ErasureHandlesMissing', 'ErasureLeaseLost', 'ErasureMarkMissing', 'ErasureRequestsInFlight', 'ErasureTextsMeanwhile',
    'ErasureUpkeepPending', 'TextEmbeddingFailed',
    'IngestJobEnqueueFailure', 'IngestJobFenced', 'IngestJobReadFailure', 'InvalidCandidateQuery',
    'JobDeadlineExceeded', 'ModelCallRefused', 'ModelCallTimedOut',
    'ModelCallFailure', 'ModelCallRetryable', 'ModelCallDeferred', 'ModelCallMisconfigured', 'ModelCallStopped', 'EmbeddingModelSwapped', 'SettingRefused',
    'ModelNotServed', 'NamedModelNotServed', 'OriginConfigurationError', 'PageAttemptsSpent', 'PageRefused', 'PageUnsendable', 'PeopleStoreFailure', 'ClosingGrantStoreFailure', 'TypeStoreFailure', 'PersonErasureFailure', 'PolicyStoreFailure', 'ProcessZoneRefused', 'ProjectionRefused', 'ProjectSettingsFailure',
    'PassageSearchFailure', 'ReadFactsOfAnotherRequest', 'ReadRuleDisagreement', 'RequestAbandoned', 'SessionConfigurationError', 'SessionStoreFailure', 'SessionTerminationFailed',
    'SpaceReadFactsFailure', 'SpaceWriteFactsFailure', 'StatementPolicyError', 'SuccessOutsideTheFence',
    'SourceWriteUnread', 'StageKeptMoving', 'TypesCorrected', 'CatalogMoved', 'StageRefused', 'StageEpochStale', 'StageStoreFailure', 'StoresHoldHer', 'StageWritersRefused', 'DerivedPastBounds', 'SectionsEnded', 'PartTooLate', 'RecordsOutOfTime',
    'TokenRejected', 'UndeclaredJobOutcome', 'UnusableModelOutput', 'VocabularySummaryFailure', 'WorkEnded', 'WorkerClosing', 'WrapAlreadyMinted', 'DocumentStopped', 'GenesysBrainError', 'TooDeep', 'ClockCorrected', 'NestedPastBound',
    'CredentialWithdrawn', 'AnotherSchema',
    'string', 'number', 'bigint', 'boolean', 'symbol', 'undefined', 'object', 'function',
] as const);
export type ErrorName = typeof ERROR_NAMES[number];

/**
 * A failure, the outcome's `failure`: an error's name; a statement's failure as a route names it; the boundary's own; a job's, as the
 * worker and the recovery keep it; a creation's own (services/core/src/http/creationRoutes.ts); and a refusal a route meets only as a
 * defect.
 */
export const FAILURES = Object.freeze([...new Set<string>([
    ...ERROR_NAMES, 'IngestJobFailure', 'not_a_problem', 'undeclared_answer', 'deadline_exceeded', 'lease_expired',
    'wait_past_horizon',
    'no_live_session', 'no_live_key', 'malformed_end_user', 'no_incarnation', 'no_receipt_ticket', 'no_erasure_mark',
    'project_id_outside_its_grammar', 'end_user_id_outside_its_form', 'erasure_meanwhile', 'no_wrap', 'operation_gone', 'caller_changed', 'no_vector',
    // A conversation's creation and its turn (conversationRoutes.ts, turnRoute.ts): an id outside its form, the credential read none, a
    // turn's columns none, its Space's counter none; a deletion in the turn's Space, or its epoch moved, while it worked.
    'conversation_id_outside_its_form', 'no_credential', 'no_turn_read', 'no_deletion_counter', 'deletion_meanwhile', 'stale_epoch',
    // A fact a turn remembered, as the masker answered it, the contract refused; its write refused otherwise than a collision or an epoch.
    'fact_unreadable', 'fact_refused',
    // A statement of an answer's path, by its code (services/core/src/http/searchRoute.ts, answerFailure); of an opened tool's (toolRoute.ts).
    'AnswerReadFailure', 'ToolReadFailure',
])]);

/** The classes of a SQLSTATE, as Postgres 17.12 lists them (share/postgresql/errcodes.txt). */
export const SQLSTATE_CLASSES = Object.freeze([
    '00', '01', '02', '03', '08', '09', '0A', '0B', '0F', '0L', '0P', '0Z', '20', '21', '22', '23', '24', '25', '26', '27', '28', '2B',
    '2D', '2F', '34', '38', '39', '3B', '3D', '3F', '40', '42', '44', '53', '54', '55', '57', '58', 'F0', 'HV', 'P0', 'XX',
] as const);

/**
 * The class of a failure's code: `connection` for one of the connection codes, looked for by name first (one of them,
 * EPIPE, has a SQLSTATE's form); a SQLSTATE's class; `none` for no code; UNLISTED for anything else -- EPERM and the
 * driver's own refusals among them.
 */
export const CODE_CLASSES = Object.freeze(['connection', ...SQLSTATE_CLASSES, 'none'] as const);
export type CodeClass = typeof CODE_CLASSES[number] | 'unlisted';

/** A connection's codes, by name: the statements' set (services/core/src/repositories/statementFailures.ts). */
export const CONNECTION_CODES: ReadonlySet<string> = CONNECTION_FAILURE_CODES;

/** The boundary's answer to a request whose deadline passed: before its body had arrived, before its route answered, or past the grace. */
export const DEADLINES = Object.freeze(['body_not_received', 'passed', 'route_did_not_end'] as const);

/** Why a request the listener was handed had no answer: its connection had closed, or its client left during its body. */
export const UNANSWERED = Object.freeze(['connection_closed', 'client_gone'] as const);

/** What an attempt of a job came to (services/core/src/worker/ingestWorker.ts, JobEnded). */
export const ATTEMPT_ENDS = Object.freeze(['succeeded', 'refused', 'failed', 'abandoned', 'retried', 'deferred', 'released', 'lease_lost', 'unrecorded'] as const);

/** The session's id, its row's uuid (services/core/src/schema/identity-access.ts, authentication_sessions). */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The ids a line holds: a closed list, each minted by the server, and a line names the one its own work minted or read from its own row,
 * never one a request carries. An id a client mints -- a memory's (services/core/src/ingest/contract.ts, MEMORY_ID) -- is the client's own
 * text in an id's grammar, and no line holds one: a refused attempt is found by its job's id and its refusal's code.
 */
export const LINE_IDS = Object.freeze({
    // A job's: `job_` and 16 bytes of a CSPRNG, minted at the ingest's 202 (services/core/src/http/ingestRoute.ts, mintIngestJobId). The
    // 202's line names the job the route minted; a job's state's line, and an attempt's, the job their statement read, never the id the
    // request's path names.
    job: id(JOB_ID),
    // A key's: `key_` and 12 bytes of a CSPRNG, minted where a key is issued, rotated or adopted (services/core/src/http/keyRoutes.ts,
    // mintKeyId). A credential's line names the key the bearer's digest found, and an answer's the key its request called with.
    key: id(KEY_ID),
    // A session's: its row's uuid, gen_random_uuid() at its insert (authentication_sessions.session_id). The exchange's line names the
    // session it minted.
    session: id(SESSION_ID),
    // A document's: `doc_` and 16 bytes of a CSPRNG, minted at its first receipt by the route's statement (maskedIngest.ts, mintDocumentId).
    document: id(/^doc_[a-f0-9]{32}$/),
    // An audit line's: the UUID the database mints, which a request in clear's line names where its rendering fails after it (clearMaterial.ts).
    audit: id(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
});

/**
 * The worker's queued work a piece of which may be put off for its pause: an end user's, a Space's or a project's deletion, the check of the names a
 * project keeps past their Spaces, a project's day's batch of the identities a deletion left, the upkeep of a root, a table, an index or a Space.
 */
export const PUT_OFF_WORK = Object.freeze(['end_user_deletion', 'space_deletion', 'project_deletion', 'kept_names', 'retiring_identities', 'upkeep_root', 'upkeep_table',
    'upkeep_index', 'upkeep_space'] as const);

/** The runners of the worker's queued work, each on the one schedule (services/core/src/worker/schedule.ts). */
export const SCHEDULED_WORK = Object.freeze(['deletions', 'upkeep', 'erasures'] as const);

/** What put it off: a lock found held, a statement past its bound, a snapshot older than the work, another failure (postgresError.ts, putOffBy); the masker, down or refusing. */
export const PUT_OFF_REASONS = Object.freeze(['lock_held', 'statement_bound', 'snapshot_held', 'statement', 'masker_unavailable', 'masker_refused'] as const);

/** A failure, by its name, its code's class, and whether a retry may answer it. */
const FAILURE_FIELDS = Object.freeze({ failure: code(FAILURES), codeClass: code(CODE_CLASSES), transient: FLAG });

/**
 * What a call of the models' provider that did not answer came to, where a question had no vector (http/answers.ts, noVector) or a job's attempt
 * ended by it (worker/ingestWorker.ts): the client's outcome, the status of the provider's answer where one came, and the provider's own code, one
 * of those its client lists, never a word of the answer.
 */
const PROVIDER = record({ outcome: code(OUTCOMES), status: COUNT, code: code(PROVIDER_CODES) });

/** How the pool's connections stood (packages/db/src/index.ts, PoolState). */
const POOL = record({ held: COUNT, idle: COUNT, waiting: COUNT, letGo: COUNT });

/**
 * A route's outcome as the answer's line holds it (services/core/src/http/server.ts, `RouteAnswer.outcome`): every name an
 * outcome of the core's carries, but `code`, which the line holds as its class (services/core/src/log/fields.ts).
 */
const OUTCOME = record({
    refusal: code(REFUSALS),
    // Of a payload the core cannot open, off its form: which place of it, as the masker named it, one of the surface's; never a name the client wrote.
    place: code(PAYLOAD_PLACES),
    reason: code(UNAUTHORIZED_REASONS),
    ...FAILURE_FIELDS,
    thrown: code(ERROR_NAMES),
    deadline: code(DEADLINES),
    // How the statement a request's end left ended on the server: its own answer, none within the bound, or never run (packages/db).
    settled: code(ENDED_STATEMENTS),
    bound: code(['depth', 'values', 'keys']),
    status: COUNT,
    jobId: LINE_IDS.job,
    repeated: FLAG,
    // A write's document and version, as its stages' lines name them; 0 and overtaken for a write its document overtook.
    documentId: LINE_IDS.document,
    version: COUNT,
    overtaken: FLAG,
    state: code(JOB_STATES),
    kind: code(['session', 'api_key']),
    keyId: LINE_IDS.key,
    minted: LINE_IDS.session,
    use: code(['data', 'admin']),
    closure: code(['complete', 'provider_not_ended']),
    maskerRefusal: code(MASKER_REFUSALS),
    maskerAnswer: code(['refused_by_the_contract']),
    revoked: FLAG,
    described: FLAG,
    rows: COUNT,
    // A chat's deletion's: the facts it took, and the answers derived from what it took that its walk retired (chatDeletionRoutes.ts).
    facts: COUNT,
    retired: COUNT,
    // A search's Spaces read, and why its reply asked in clear stays masked (searchRoute.ts, toolRoute.ts).
    spaces: COUNT,
    degraded: code(DEGRADED_REASONS),
    // An answer's or its reason's counts: what it wanted, the models' calls -- the chat model's, as the masker's completions sent them, and
    // the vectors' --, the agent's steps and its tools' calls, the handles its answer cites, the masker's calls, the refusal of a step's
    // model that ended the agent, and a remember completion's after a release, which kept nothing (searchRoute.ts, countsOf). Never a word
    // of content.
    want: code(QUESTION_WANTS),
    modelCalls: COUNT,
    steps: COUNT,
    toolCalls: COUNT,
    handles: COUNT,
    maskerCalls: COUNT,
    declined: code(['model_refused']),
    provider: PROVIDER,
    rememberFailed: code([...MASKER_REFUSALS, 'masker_unavailable', 'model_unusable']),
    // The prompts it was asked under, the one digest this build's answers carry (answer/prompts.ts, PROMPT_DIGEST).
    prompt: code([PROMPT_DIGEST]),
    // An opened tool's call: the texts the masker masked of it, and whether the tool refused it by name (toolRoute.ts).
    maskings: COUNT,
    toolRefused: FLAG,
    // A request released to be rendered in clear on the sealed path: its audit line's id, which a rendering that fails after it names.
    released: LINE_IDS.audit,
    // A poll's: the changes its page held and its window examined, whether it reached the head, how its cursor was read, and a poll at the
    // head answered from its cursor alone (feedRoute.ts).
    items: COUNT,
    examined: COUNT,
    head: FLAG,
    view: code(['none', 'same', 'narrowed', 'truncated']),
    early: FLAG,
});

/**
 * Who a request came from, as its answer's line says it, so that whoever runs an installation sees with which client, of which release, each
 * key calls: a client of the product's own by its name and its release's numbers, where its User-Agent is its own to the last character
 * (packages/surface/src/userAgent.ts), nothing of any other; and the key a key's request called with, by its id. Never a session's id, nor
 * whose it is; and where no key calls, no client beside an id of the outcome's (OUTCOME_IDS).
 */
const CALLER = record({ client: code(CLIENT_NAMES), release: record({ major: COUNT, minor: COUNT, patch: COUNT, dev: FLAG }), key: LINE_IDS.key });

/**
 * The members of an outcome that name something by its id: the session minted, the job of a write, the key made, the audit line of a request in
 * clear. Its row in the database says whose request it was, so that a client named beside it would be a person's (http/server.ts, logged).
 */
export const OUTCOME_IDS: readonly string[] = Object.freeze(Object.entries(OUTCOME.fields).filter(([, { kind }]) => kind === 'id').map(([name]) => name));

/**
 * A job's outcome as an attempt's line holds it: its counts and closed codes, never a pointer, a field's name or a memory's id. Its
 * counts are the server's measures -- the rows written, the values redacted, the records a third stage dropped, the issues' pointers
 * counted --, none a number the client wrote: a measure of what the client's content gave moves with it, within its bound.
 */
const JOB_OUTCOME = record({
    written: COUNT,
    redactedLarge: COUNT,
    recordsDropped: COUNT,
    pagesRefused: COUNT,
    // The ingest's rejections, an abandonment's reasons, and the refusals a stage writes of its own: a page masked before an erasure or a veto,
    // or under a profile weaker than its project's now, which the core cannot mask again, the client's to send again, and a version's
    // publication changed (documentStages.ts, STAGE_ENDS).
    reason: code([...new Set<string>([...Object.keys(REJECTION_STATUS), ...ABANDON_REASONS, 'masked_before_an_erasure', 'masked_before_a_veto',
        'masked_under_a_weaker_profile', 'publication_changed'])]),
    paths: COUNT,
    ...FAILURE_FIELDS,
    provider: PROVIDER,
    // Of a third stage that left some of its version's text unread (stageThree.ts): its sections, those it read nothing of and those it read in part.
    sections: COUNT,
    unread: COUNT,
    inPart: COUNT,
});

/** Which embedder: the queries', the API's; or the worker's, of the ingest by document's texts. */
const PURPOSE = code(['query', 'document']);

/**
 * The core's events. The process's own: its start, its refusal, its end and its failure (services/core/src/process/). A request's, each
 * with its trace id: its answer, or why it had none, and a query's vector kept truncated (embedderLines.ts). The worker's: an attempt's
 * end, the queue's passes and recoveries that failed, the listening in force, and its embedder's vectors kept truncated.
 */
export const CORE_EVENTS = Object.freeze({
    core_started: Object.freeze({ process: code(PROCESSES), publicPort: COUNT, internalPort: COUNT }),
    core_start_refused: Object.freeze({ process: code(PROCESSES), setting: code(SETTING_NAMES), reason: code(START_REASONS) }),
    core_stopped: Object.freeze({ process: code(PROCESSES), signal: code(STOP_SIGNALS), durationMs: DURATION }),
    core_failed: Object.freeze({ process: code(PROCESSES), why: code(PROCESS_FAILURES), ...FAILURE_FIELDS }),
    // The schema's step (process/schema.ts): the schema made, kept or brought by its steps to the tree's; or refused, a database whose
    // schema no step leads from.
    schema_ready: Object.freeze({ how: code(['made', 'kept', 'evolved']), steps: COUNT }),
    schema_refused: Object.freeze({ reason: code(['another_schema']) }),
    http_answered: Object.freeze({
        plane: code(PLANES),
        operation: code(OPERATIONS),
        method: code(http.METHODS),
        status: COUNT,
        durationMs: DURATION,
        written: FLAG,
        caller: CALLER,
        problem: code(PROBLEM_CODES),
        outcome: OUTCOME,
        pool: POOL,
    }),
    http_unanswered: Object.freeze({
        plane: code(PLANES),
        operation: code(OPERATIONS),
        method: code(http.METHODS),
        why: code(UNANSWERED),
        durationMs: DURATION,
    }),
    job_attempt_ended: Object.freeze({
        jobId: LINE_IDS.job,
        documentId: LINE_IDS.document,
        version: COUNT,
        stage: COUNT,
        attempt: COUNT,
        state: code(ATTEMPT_ENDS),
        durationMs: DURATION,
        outcome: JOB_OUTCOME,
        pool: POOL,
    }),
    queue_pass_failed: Object.freeze({ ...FAILURE_FIELDS, failedPasses: COUNT, pauseMs: DURATION }),
    // A piece of the worker's queued work put off: which work, what put it off, the class of the code of the failure it threw -- none
    // where the work read its own put-off, which its reason names --, its attempts in a row and its pause; never an id or a name.
    work_put_off: Object.freeze({ work: code(PUT_OFF_WORK), reason: code(PUT_OFF_REASONS), codeClass: code(CODE_CLASSES), attempts: COUNT, pauseMs: DURATION }),
    // A pass of a runner of the worker's queued work that failed before it could put any piece off -- its claim's statement, the database
    // gone --, taken again after its pause: which runner, the failure, the failed passes in a row and the pause.
    work_pass_failed: Object.freeze({ work: code(SCHEDULED_WORK), ...FAILURE_FIELDS, failedPasses: COUNT, pauseMs: DURATION }),
    queue_recovery_failed: Object.freeze({ ...FAILURE_FIELDS, failedRecoveries: COUNT, pauseMs: DURATION }),
    queue_sweep_failed: Object.freeze({ ...FAILURE_FIELDS }),
    audit_sweep_failed: Object.freeze({ ...FAILURE_FIELDS }),
    sign_in_sweep_failed: Object.freeze({ ...FAILURE_FIELDS }),
    tombstone_sweep_failed: Object.freeze({ ...FAILURE_FIELDS }),
    account_sweep_failed: Object.freeze({ ...FAILURE_FIELDS }),
    queue_held_horizon_failed: Object.freeze({ ...FAILURE_FIELDS }),
    queue_listening: Object.freeze({ resumed: FLAG }),
    embedding_truncated: Object.freeze({ purpose: PURPOSE }),
});
export type CoreEvents = typeof CORE_EVENTS;
