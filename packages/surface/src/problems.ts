// THE PROBLEM TABLE: every code a refusal of the surface answers with, its status, what a client does about it, whether the same request asked
// again may succeed, and what its caller does next. One place: the boundary and the routes build their answers from it
// (services/core/src/http/answers.ts), and ./tools/check-surface holds every operation's declared codes to it. A refusal is application/problem+json
// (RFC 9457): `type` and `title` per code, `status`, and for a machine `code`, the stable identifier an agent and the SDKs read, `action`, a closed
// set, `retryable`, whether the SAME request, asked again, may succeed, after Retry-After when one is sent -- one that must change is not, as
// stale_epoch, answered by sealing again --, and `nextStep`, the code's. Its extras are typed by code: `issues`, `spacePositions`,
// `readSpacePositions`, `writerPositions`, `currentEpoch`, `state`, `openVersion`, `heir` and `accounts`. Never content, a secret or a message of a process
// inside. THE 401s: one decided from the request alone -- the credential's prefix, the request proof absent, stale or not verifying, the masker's
// channel -- is a code of its own; one that depends on what the store holds is the one `unauthorized`, which says nothing of it, its reason the
// answer's outcome, never the wire. NOT_ON_THE_WIRE holds the codes that do not travel, each with what answers in its place, refused in a declaration.

import { COPIES_MOST } from '../../masker-wire/src/copies.ts';
import type { ExitLevel } from '../../masker-wire/src/index.ts';
import type { ACTIONS } from './actions.ts';
import { atPlace } from './jsonSchema.ts';
import { MCP_OLDER_REVISIONS, MCP_REVISION, MCP_REVISIONS } from './mcp.ts';

export type Action = typeof ACTIONS[number];

export type ProblemSpec = {
    readonly status: number;
    readonly action: Action;
    readonly retryable: boolean;
    readonly title: string;
    /** What its caller does next, for the code's every cause, one sentence: what a refusal of it says unless its door knows more (CLIENT_PROBLEMS). */
    readonly nextStep: string;
};

const spec = (status: number, action: Action, retryable: boolean, title: string, nextStep: string): ProblemSpec => Object.freeze({ status, action, retryable, title, nextStep });

/** The codes that travel on the wire, each with its status, its action and whether a retry may answer. */
export const PROBLEMS = Object.freeze({
    // The boundary's own.
    not_found: spec(404, 'none', false, 'No such route', 'Call a path and a method the served document declares (getSurface; at the edge, getEdgeSurface).'),
    method_not_allowed: spec(405, 'fix_request', false, 'Method not allowed on this route', 'Call the route with a method its Allow header lists.'),
    expectation_failed: spec(417, 'fix_request', false, "The request's expectation is not 100-continue, the one this server meets",
        'Send the request with no Expect, or with Expect: 100-continue.'),
    unstorable_text: spec(400, 'fix_request', false, 'Text no row can hold: a NUL or an unpaired surrogate',
        'Send the text again without the NUL or the unpaired surrogate, which no row holds.'),
    unsupported_media_type: spec(415, 'fix_request', false, 'The body is not JSON in UTF-8',
        'Send the body in the media type its operation declares: JSON in UTF-8, or on a sealed route its envelope (application/jose).'),
    body_too_large: spec(413, 'fix_request', false, "The body is past the route's bound",
        "Send less in one request, within its route's bound: a document a page at a time, any other body with fewer or shorter members."),
    body_too_complex: spec(400, 'fix_request', false, "The body's structure is past the route's bound",
        "Send the body with fewer levels and members, within the route's bound."),
    malformed_body: spec(400, 'fix_request', false, 'The body does not decode or parse', 'Send a body that decodes and parses as its media type declares.'),
    request_timeout: spec(408, 'retry', true, "The request's body did not arrive within its deadline",
        'Send the request again, its body whole within the deadline.'),
    deadline_exceeded: spec(503, 'retry', true, "The request's deadline passed",
        'Ask again after Retry-After, a write under the same Idempotency-Key, which makes it the same write.'),
    internal: spec(500, 'none', false, 'Internal error',
        'Ask again later: a write under the same Idempotency-Key is the same write; if it persists, report it to the operator with its '
            + 'requestId, where the refusal names one.'),
    // The credential.
    unauthorized: spec(401, 'reauthenticate', false, 'Unauthorized',
        'Sign in again (createSession), or call with a live key: the credential is ended, revoked or unknown.'),
    unbound_credential_edge_only: spec(401, 'use_edge', false, 'An edge credential holds at the edge alone',
        'Call the edge with the edge credential, or the core with a session or a key and its proof.'),
    bound_credential_requires_request_proof: spec(401, 'seal_request', false, 'A bound credential holds at the core alone, with its proof',
        'Call the core with a session or a key and its proof, as the clients do; the edge takes an edge credential alone (createEdgeToken).'),
    client_proof_missing: spec(401, 'sign_request', false, 'The request proof is missing',
        'Sign the request with the client key the credential is bound to (GB-Request-Proof), as the clients do.'),
    client_proof_stale: spec(401, 'sign_request', false, 'The request proof is outside its window, or for another request',
        'Sign the request again now, for this very method and URL, at a clock set right: a proof holds within its window alone.'),
    client_proof_invalid: spec(401, 'sign_request', false, 'The request proof does not verify with its key',
        'Sign the request with the private half of the client key the credential is bound to.'),
    rotation_requires_old_key_proof: spec(401, 'reauthenticate', false, "The rotation lacks the old key's proof",
        "Send the rotation with the current key's proof beside the new key's, or sign in again (createSession)."),
    rotation_new_key_unproven: spec(401, 'reauthenticate', false, "The rotation lacks the new key's proof",
        "Send the rotation with the new key's proof over the same object, or sign in again (createSession)."),
    channel_refused: spec(401, 'none', false, "The masker's channel is refused: its service identity, or the admission's ticket -- absent, forged, past its end or another request's",
        "Admit the request again (internalEdgeAdmit, internalEdgeAdmitSearch) and call with its ticket before its end, on the masker's service identity."),
    exchange_key_unbound: spec(400, 'restart_login', false, "The provider's token commits to another key",
        "Start the sign-in again: the provider's token commits to the key the exchange sends."),
    exchange_key_required: spec(400, 'restart_login', false, 'The exchange takes a bound key',
        "Start the sign-in again with a client key, which the provider's token commits to."),
    exchange_proof_invalid: spec(400, 'restart_login', false, "The exchange's proof does not verify",
        "Start the sign-in again, the key's proof made over this exchange."),
    exchange_key_not_new: spec(400, 'restart_login', false, 'A closure of a compromise takes a key no session of the subject was minted under or holds',
        'Start the sign-in again with a client key made for it, never one a session of the subject was minted under or holds.'),
    admin_session_required: spec(403, 'use_admin_session', false, "An administration write takes the administrator's session",
        "Ask it with the administrator's session (createSession, use admin)."),
    data_session_required: spec(403, 'use_data_session', false, "The data plane takes the data plane's session",
        "Ask it with a session of the data plane (createSession, use data), not the administrator's."),
    edge_token_requires_session: spec(403, 'seal_request', false, 'An edge token is minted by a bound session alone',
        'Mint the edge credential with a bound session: a key mints none.'),
    api_key_required: spec(403, 'fix_request', false, "The operation is an app's: its API key alone asks it",
        'Ask it with an API key of the app (createKey), never a session.'),
    // The request.
    invalid_request: spec(400, 'fix_request', false, 'Invalid request',
        "Send the request again with each place its issues name held to the operation's declaration (getSurface)."),
    idempotency_key_required: spec(400, 'fix_request', false, 'An Idempotency-Key is required',
        'Send an Idempotency-Key, a lowercase UUIDv4, the same one when the same write is asked again.'),
    malformed_idempotency_key: spec(400, 'fix_request', false, 'The Idempotency-Key is malformed', 'Send the Idempotency-Key as a lowercase UUIDv4, bare.'),
    idempotency_key_reused: spec(422, 'use_new_idempotency_key', false, 'The Idempotency-Key named another request',
        "Send the key's first request again with every input it was sent with, its consent among them, or this one under a new "
            + 'Idempotency-Key: that one named another request, or what it made is gone.'),
    idempotency_key_mismatch: spec(400, 'fix_request', false, "The envelope's Idempotency-Key is not the header's",
        "Seal the envelope with the Idempotency-Key of the request's header."),
    end_user_mismatch: spec(400, 'fix_request', false, "The envelope proof's end user is not GB-End-User",
        "Name in the envelope's proof the end user GB-End-User names."),
    if_match_required: spec(428, 'fix_request', false, 'If-Match is required', 'Read the app (getApp) and send its revision in If-Match.'),
    revision_mismatch: spec(412, 'fix_request', false, 'The revision changed',
        'Read the app again (getApp), and send the change with its current revision in If-Match.'),
    reply_key_required: spec(400, 'fix_request', false, 'The envelope carries no reply key',
        'Seal the request with a reply key in its envelope (rpk), as the clients do.'),
    reply_key_invalid: spec(400, 'fix_request', false, 'The reply key is not a public P-256 JWK',
        'Send a public P-256 JWK minted for this request as its reply key.'),
    rate_limited: spec(429, 'retry', true, 'Rate limited', 'Ask again after Retry-After.'),
    // The envelope.
    envelope_expired: spec(400, 'reseal', false, 'The envelope expired', 'Seal the request again now: an envelope holds within its window alone.'),
    envelope_not_yet_valid: spec(400, 'reseal', false, "The envelope is not valid yet: the client's clock is ahead",
        "Set the client's clock right, then seal the request again."),
    envelope_invalid: spec(400, 'fix_request', false, 'The envelope is invalid',
        "Seal the request again as the clients seal it, its header and its payload the operation's."),
    envelope_header_mismatch: spec(400, 'fix_request', false, "The envelope's header does not match the request",
        "Seal the envelope for this request's method, path and Space."),
    session_mismatch: spec(400, 'fix_request', false, "The envelope names another session", 'Seal the envelope under the session that sends it.'),
    ingress_key_rotated: spec(400, 'refresh_certificates', false, "The masker's ingress key rotated",
        "Read the masker's certificates again (getMaskerCertificates), and seal to its current ingress key."),
    masker_unavailable: spec(503, 'retry', true, 'The masker is unavailable', 'Ask again after Retry-After: nothing was written.'),
    answer_unavailable: spec(503, 'ask_rows', false, 'The answer cannot be made here: the rows alone are answered',
        "Ask for the rows alone (\"want\": \"rows\") meanwhile: the answer is its operator's to bring back."),
    model_provider_refused: spec(503, 'ask_admin', false, "The model provider refuses this installation's calls",
        "Stop here, since the same request meets the same refusal, and tell whoever runs the installation that its model provider refuses "
        + "its key, its address or its account: the core's log says why."),
    content_too_long: spec(413, 'fix_request', false, "The content is past the masker's bound: a document is sent a page at a time",
        'Send less in one request: a shorter question, a document a page at a time.'),
    clear_refused: spec(400, 'fix_request', false, "A marked name is refused, its issue says why: a person's, an organization's or a place's name, marked alone, "
        + 'is shown to the model of an answer asked in clear where the deployment configures that model and the project releases its family; never an '
        + 'identifier, a card or an amount. Ask without the mark, or as the issue says: unreleased, a project administrator sets a family\'s release on '
        + '(PUT /v1/projects/{projectId}/policy, release); unconfigured, the deployment configures the model',
        'Ask without the mark, or as its issue says: an unreleased family released by an administrator (putPolicy), an unconfigured model by the deployment.'),
    // The project, its Spaces, its jobs, its keys and apps.
    project_not_found: spec(404, 'none', false, 'No such project', 'Name a project listProjects lists, by its projectId.'),
    not_a_member: spec(403, 'ask_admin', false, 'Not a member',
        "Name a Space the credential reads: a person asks the project's administrator to add her (addMember), a key's holder asks for a key whose cones name it (createKey)."),
    account_required: spec(409, 'fix_request', false, 'The project needs an account named',
        "Create the project again naming one of the accounts this answer lists (accounts), by its id, as its account."),
    not_an_account_member: spec(403, 'ask_admin', false, 'No role in the account that creates projects',
        'Ask who administers the account for a role that creates projects, or name another account of yours.'),
    plan_limit: spec(409, 'ask_admin', false, "The account's plan holds no more projects",
        "Delete a project the account no longer needs (deleteProject), or ask who administers the account for a plan that holds more."),
    account_suspended: spec(403, 'ask_admin', false, 'The account is suspended',
        'Ask who administers the account to settle what suspended it: it creates no project until then.'),
    accounts_unavailable: spec(503, 'retry', true, 'The account service is unavailable',
        'Ask again after Retry-After under the same Idempotency-Key: nothing was written, and the project asked for is the same.'),
    project_not_active: spec(403, 'ask_admin', false, 'The project is not active',
        "Ask the project's owner: an inactive or suspended project answers nothing until its operator makes it active again, and one the detail calls read-only answers its reads alone."),
    project_frozen: spec(423, 'ask_admin', false, 'The project is frozen',
        'Read meanwhile, which a frozen project answers, and ask its owner: its writes wait for its operator to make it active again.'),
    space_not_found: spec(404, 'list_spaces', false, 'No such Space', 'Name a Space listSpaces lists, by its spaceId.'),
    space_rekeying: spec(409, 'retry', true, 'The Space is rekeying', "Ask again after Retry-After, once the Space's rekeying ends."),
    stale_epoch: spec(409, 'reseal', false, "The Space's epoch is past",
        "Seal the request again to the Space's current epoch, which this answer names (currentEpoch)."),
    entity_collision: spec(409, 'fix_request', false, 'An identity of the request collides with a saved one',
        "Report it to the operator with the requestId: two names of the project share an identity's id, and the same write meets it again."),
    version_open: spec(409, 'close_version', false, 'A version of the document is open: a page sent alone waits for its pages, or names it closed',
        "Send the open version's pages, or name it closed in the page's provenance (closes, the problem's openVersion)."),
    document_deleted: spec(409, 'none', false, "The document was deleted after the write's admission, or its version left open: a new upload sends it again",
        'Send the document anew, as a new upload.'),
    memory_id_taken: spec(409, 'use_new_memory_id', false, "The memory id names another write's family: another writer's, a page's or an item's",
        "Write under another memory id: this one names another write's family."),
    memory_id_reserved: spec(400, 'use_new_memory_id', false, "The memory id is of the form the core mints its own in: a client's first digit is 0 to 7",
        "Write under a memory id of a client's form, as the clients mint one."),
    zone_invalid: spec(400, 'fix_request', false, "The speaker's zone is no offset in use: whole minutes east of UTC, from -720 to 840",
        "Send the speaker's zone in whole minutes east of UTC, from -720 to 840, or none."),
    replaces_not_a_memory: spec(422, 'fix_request', false, 'The document the write replaces is no memory: a document or an item changes by its own versions',
        "Name in replaces a memory's document, or send the document's next version under its own id."),
    replaces_itself: spec(422, 'fix_request', false, "A memory replaces another, never itself: written again under its id, it is the memory's next version",
        'Write the memory again under its own id for its next version, with no replaces.'),
    replaces_version_moved: spec(409, 'fix_request', false, 'The memory replaced is not at the version the write names, or is none its writer reads: read it again',
        'Read the memory again (search), and name its current version, or none.'),
    job_not_found: spec(404, 'none', false, 'No such job',
        'Name a job the credential enqueued by the jobId its 202 named; a day past its end, cite the write by its documentId and version.'),
    document_not_found: spec(404, 'none', false, 'No such document in the Space', "Name a document the Space holds, by the documentId a search's row gives."),
    conversation_not_found: spec(404, 'none', false, "No conversation of yours under this id in the Space",
        'Name a conversation of yours in this Space, or start one (createConversation).'),
    message_not_found: spec(404, 'none', false, 'No turn under this id in the conversation', 'Name a turn of this conversation by the id its reply gave.'),
    message_deleted: spec(410, 'none', false, 'The turn was deleted: its request is answered no more',
        'Ask again in a new turn (sendMessage): this one was deleted.'),
    answer_retired: spec(410, 'none', false, "The turn's answer was retired: a source it rested on was deleted, withheld by the masking profile or rewritten by an erasure",
        'Ask again in a new turn (sendMessage): a source the answer rested on is read no more, as its note says.'),
    operation_not_permitted: spec(403, 'ask_admin', false, 'Operation not permitted',
        "Ask an administrator of the project: the credential's role or its key's operations do not hold this one."),
    key_not_found: spec(404, 'none', false, 'No such key', 'Name a key listKeys lists, by its keyId.'),
    app_not_found: spec(404, 'none', false, 'No such app', 'Name an app listApps lists, by its appId.'),
    type_not_found: spec(404, 'none', false, "No type of the project's catalog under this id", "Name a type the project's catalog holds, by its typeId."),
    type_name_taken: spec(409, 'fix_request', false, "A type of the project's catalog or of the base vocabulary holds the name: declare another",
        "Declare the type under another name; for a type an administrator declared under a name no base type holds, its next version by its typeId (listTypes)."),
    type_not_declarable: spec(409, 'fix_request', false, "A type of the base vocabulary, or one stored under a base type's name, takes no declared version: declare a type of its own",
        'Declare a type of its own, under a name the base vocabulary does not hold.'),
    incompatible_version: spec(409, 'fix_request', false, 'A version adds optional fields with their defaults and changes nothing else: declare a new type',
        'Declare a new type for this contract, or a version that only adds optional fields, each with its default.'),
    type_moved: spec(409, 'fix_request', false, 'The type changed since the declaration read it: read the catalog and declare again',
        'Read the catalog again (listTypes), and declare the version against the type as it now stands.'),
    type_holds_data: spec(422, 'fix_request', false, "The type's text names a person or holds a value: write it in general words",
        "Write the type's texts at the paths it names in general words, with no person's name and no value."),
    type_closed: spec(409, 'fix_request', false, "The type's version is closed: it takes no new record",
        'Write the records under an open version of the type (listTypes), or ask an administrator to open this one again (closeType).'),
    type_not_declared: spec(409, 'fix_request', false, "The type's version is no administrator's declaration: a typed write names a declared version",
        'Name a version an administrator declared, by its typeId and version as listTypes lists it, or ask an administrator to declare it (declareType).'),
    selector_mismatch: spec(400, 'fix_request', false, "A typed write's payload names another type or version than its envelope's selector",
        "Seal the write again with its payload naming the type and version its envelope's selector names, as the clients seal a typed write."),
    records_invalid: spec(400, 'fix_request', false, "A typed write's records do not hold to its type's contract: its issues name each value's path, a member the type does not hold by its place, never a value",
        "Change the records where its issues point, a member the type does not hold by its place in its record, to the version's contract (listTypes), and write them again."),
    copies_mismatch: spec(400, 'fix_request', false, "A write's payload holds other tags than its envelope declares it copies",
        'Seal the write again with its envelope naming each tag its payload copies, once, and no other, as the clients seal it.'),
    tag_not_readable: spec(400, 'fix_request', false, 'A write holds a tag its writer reads in clear nowhere: write the value',
        'Write the value itself in place of the tag: its writer reads that tag in clear nowhere.'),
    copy_not_masked: spec(400, 'fix_request', false, "A tag the write copies, made its value, is not told apart where it stands -- one value with another copied tag's, a longer value of its kind read through it --: write it apart, in a write of its own, or the value itself",
        'Write the copied value apart, in a write of its own, or the value itself in place of its tag.'),
    closing_grant_not_found: spec(404, 'none', false, 'No closing grant of the project under this id', 'Name a grant listClosingGrants lists, by its grantId.'),
    end_user_not_found: spec(404, 'none', false, "No end user of the key's app under this id",
        "Name an end user the key's app minted (createEndUser) and has not deleted."),
    key_already_replaced: spec(409, 'fix_request', false, 'The key was replaced already', "Act on the key that replaced it, the problem's heir."),
    key_not_held: spec(403, 'fix_request', false, 'The key is held by another', 'Act on a key the caller holds, or adopt it first (adoptKey).'),
    owner_not_removable: spec(409, 'fix_request', false, "The project's owner administers it always",
        'Name another administrator: the owner is never removed.'),
    identity_not_found: spec(404, 'none', false, 'No identity of the project under this id', 'Name an identity listIdentities lists, by its id.'),
    link_across_veto: spec(409, 'fix_request', false, 'The link would hold in one class a pair a veto keeps apart',
        'Link identities whose classes no veto keeps apart, or take the veto back first: link its very pair, or remove the unmerge that wrote it (removeUnmerge).'),
    class_too_large: spec(409, 'fix_request', false, 'The link would make a class of more than 257 identities',
        'Link fewer identities into the class, or part it first (unmergeIdentities).'),
    link_type: spec(409, 'fix_request', false, "A link across two types names one of them as the class's type; within one, none or its own",
        "Send the link again with its type one of the two identities' types, or none where they share one."),
    not_one_class: spec(409, 'fix_request', false, 'The members are not a part of one class',
        'Name members of one class at the generation read (listIdentities), never the class whole.'),
    generation_moved: spec(409, 'fix_request', false, "The project's classes stand at another generation than the one its caller read",
        'Read the classes again (listIdentities), and name the current generation.'),
    unmerge_not_found: spec(404, 'none', false, 'No veto an unmerge of the project wrote at this generation stands',
        "Name the generation an unmerge's answer gave, while its vetoes stand."),
    generation_not_kept: spec(409, 'fix_request', false, 'The project keeps no generation of its classes under this number',
        'Propose the erasure again (proposeErasure), and confirm at its generation.'),
    not_proposed: spec(409, 'fix_request', false, 'An id confirmed is not one the proposal holds at the generation named',
        'Confirm only ids the proposal holds at the generation named (proposeErasure).'),
    erasure_not_found: spec(404, 'none', false, 'No erasure of the project under this id', 'Name an erasure by the erasureId its confirmation gave.'),
    account_not_found: spec(404, 'none', false, 'No person of the project, and no writer of it, under this subject',
        'Name a person or a writer of the project by her subject.'),
    person_request_not_found: spec(404, 'none', false, "No request of the person's under this id",
        "Name a request by the requestId its asking gave: its asker's own, or one the project's open requests list (listPersonRequests)."),
    person_request_closed: spec(409, 'fix_request', false, 'The request is closed already',
        'Read its state (getPersonRequest): a new request asks again (askErasure, askVeto).'),
    unavailable: spec(503, 'retry', true, 'Unavailable', 'Ask again after Retry-After: a write sent again as it was, under the same Idempotency-Key, is the same write.'),
} satisfies Record<string, ProblemSpec>);

export type ProblemCode = keyof typeof PROBLEMS;

/** What a person or an agent does where an answer's model did not answer, a 503 with its wait: its refusal's detail. */
export const ANSWER_MODEL_WAIT = 'The model that writes the answer did not answer now: ask again once the retry-after passes, or ask for the rows alone '
    + '("want": "rows"), which no model writes.';

/**
 * What a person or an agent does where an answer cannot be made here -- its model not configured or stopped for the project, or a check
 * between the core and the masker refused, whose reason the operator's line holds --: answer_unavailable's detail, which its action says.
 */
export const ANSWER_DOWN = 'The answer cannot be made here: its operator fixes it, and the rows alone ("want": "rows") are answered meanwhile.';

/** What a project its account is closing still answers: project_not_active's detail there, and in no other state. */
export const PROJECT_READ_ONLY = 'The project is read-only while its account closes: its documents, records and conversations are read and exported, and nothing is written, searched or answered.';

/**
 * What a person or an agent does where the model provider refused the very call that reads a question and no wait is known to end it -- a model
 * it does not serve, a path, a question it does not take --: the detail of an `unavailable`, the code the case keeps for the whole of 1.x.
 */
export const QUESTION_REFUSED = 'The model provider refused to read this question, and a wait may not end it: where asking again meets this once more, '
    + "stop, and tell whoever runs the installation, whose core's log says why.";

/** What a person does where the provider's quota or budget is spent, of a question's vector or of an answer's model: the detail of an `unavailable`, the code the case keeps for the whole of 1.x. */
export const QUOTA_SPENT = "The model provider's quota is spent, and no wait of seconds renews it: have whoever pays for the provider's calls renew or raise it, then ask again. What was written is kept.";

/** The details of the core's refusals the edge passes on as the core wrote them, and no other text. */
export const CORE_DETAILS: readonly string[] = Object.freeze([ANSWER_MODEL_WAIT, ANSWER_DOWN, QUESTION_REFUSED, QUOTA_SPENT, PROJECT_READ_ONLY]);

/** What a writer does at the edge, whose writes hold a content and no records, with one that copies more tags than a write takes: the detail of its `body_too_large`. */
export const COPIES_PAST_MOST = `A write's content copies ${COPIES_MOST} different tags of masked reads at the most: write the value itself in place of the others, or copy them into another write.`;

/** Every detail a refusal of the edge's may hold, the core's and its own: what the hosted MCP says of one in its tool's result. */
export const EDGE_DETAILS: readonly string[] = Object.freeze([...CORE_DETAILS, COPIES_PAST_MOST]);

/** The line that adds a profile, each flag a profile needs: what gb profile add's usage begins with, and what a missing profile's next step names. */
export const PROFILE_ADD = 'gb profile add <name> --endpoint <origin> --environment <prod|staging|dev> --issuer <url> --client-id <id> --anchor <file>';

/** A code only a client makes, never on the wire: its next step, as a code of the table says its own. */
export type ClientProblemSpec = { readonly nextStep: string };

const client = (nextStep: string): ClientProblemSpec => Object.freeze({ nextStep });

/**
 * How a door has a call made again: `read`, one that only reads; `written`, what it adds of a write, which the core may have made where its
 * answer was refused or never came, so that one sent again as new is a second; `anew`, how the door's client takes another anchor.
 */
export type DoorWords = { readonly read: string; readonly written: string; readonly anew: string };

/** The next step of each of the clients' refusals that turns on the call it refused, or on the client that made it, in a door's words. */
export const doorSteps = ({ read, written, anew }: DoorWords) => Object.freeze({
    transport_failed: `${read} once the core is reachable.${written}`,
    unexpected_answer: `Check what answers at the endpoint, a proxy's page in the place of the core's problem. ${read} once the core answers there.${written}`,
    response_invalid: `Report it with the requestId: the core's answer did not hold its declared schema, and nothing of it was taken.${written}`,
    reply_malformed: `${read}; if it persists, report it with the requestId: the answer is no reply the client opens, and nothing of it was taken.${written}`,
    reply_alg_unsupported: `Use a client of the core's release: the reply is of an algorithm or a profile this one does not open.${written}`,
    reply_not_for_request: `${read}: the reply answers another request, which the client never takes for this one.${written}`,
    reply_unauthentic: `${read}; if it persists, report it with the requestId: the reply does not open under the key minted for it.${written}`,
    reply_not_for_result: `${read}; if it persists, report it with the requestId: the rendering is of another result than the masked one beside it.${written}`,
    reply_signature_invalid: `Read the masker's certificates again (getMaskerCertificates). ${read}; if it persists, report it with the requestId.${written}`,
    reply_signing_key_unknown: `Take the anchor's file as the installation has it now, and ${anew}. ${read}, a minute later where it is refused still: the rendering is signed by a key no certificate the client verified names.${written}`,
    output_too_deep: `Report it with the command: the CLI prints no value deeper than an answer it takes, and printed none of this one.${written}`,
    projection_invalid: `Report it with the command: the answer did not hold the stdout its view declares, and nothing of it was printed.${written}`,
    anchor_root_unknown: `Take the anchor's file as the installation has it now, or ask the operator for it, and ${anew}: the anchor this one holds has no root that signs the masker's certificates.`,
    anchor_root_revoked: `Ask the operator for the anchor that holds the new main root, which signs the masker's certificates in the place of the revoked one, and ${anew}.`,
});

/**
 * What the SDKs and the CLI say of a write the core may have made: under its key and its ids the same write, under others another; one with none,
 * looked for first, a memory not taken for missing because it is not found, since no read finds one that waits to be indexed.
 */
const PERHAPS_WRITTEN = 'write may have been made: send it again under the Idempotency-Key and the ids it had where you hold them, else look first at what is there; '
    + 'a memory not found may still be waiting to be indexed.';

const CLIENTS: DoorWords = { read: 'Ask a read again', written: ` A ${PERHAPS_WRITTEN}`, anew: 'make the client anew from it' };

const clients = <K extends string>(steps: Readonly<Record<K, string>>): Readonly<Record<K, ClientProblemSpec>> =>
    Object.fromEntries(Object.entries<string>(steps).map(([code, step]) => [code, client(step)])) as Record<K, ClientProblemSpec>;

/**
 * THE CLIENTS' OWN CODES, beside the table: each a refusal a client makes before any request or of an answer it cannot take -- the CLI's, the
 * SDKs', the anchor's, the reply's --, with its next step, which every door says as it says a code's of the table; a code of the table a client
 * makes says the table's, and a door its own where it knows more: a command line's help, a tool's input schema, a tool's call made again.
 */
export const CLIENT_PROBLEMS = Object.freeze({
    usage: client('Give the line again as the help of the command it names prints it (gb <command> --help); gb --help lists the commands.'),
    profile_missing: client(`Add a profile with ${PROFILE_ADD}, or name one the configuration holds with --profile or GB_PROFILE.`),
    profile_exists: client('Add it under another name, or write over the one there with --force.'),
    config_invalid: client('Mend or remove the configuration file it names, then add the profile again (gb profile add).'),
    config_busy: client('Add the profile again once the other gb profile add of this machine has ended: one writes the configuration at a time.'),
    manifest_invalid: client("Write the working folder's manifest again (gb init --project <projectId> --force)."),
    manifest_endpoint_foreign: client('Run it under the profile the manifest names, or write the manifest again under this one (gb init --force).'),
    anchor_missing: client(
        "Give the client the installation's anchor, which verifies the masker's certificates: for a profile, give its whole gb profile add line again, its --anchor the installation's file, and --force; an SDK client takes it in its options, with its environment."),
    anchor_state_invalid: client(
        "Make the anchor's state file it names readable and writable again, never removed, which would lower its floors; else ask the operator."),
    credential_missing: client(
        "Sign in (gb auth login), or give a key with its client key (GB_API_KEY, GB_CLIENT_KEY) or a session's file (GB_CREDENTIALS); an SDK client takes its credential in its options."),
    credential_invalid: client(
        'Give the credential again as it was issued, its bearer with no white space around it and a client key that loads, or sign in again (gb auth login).'),
    credential_file_exposed: client("Make the file it names the user's alone, at 0600, with no ACL that lets another read it."),
    credential_not_stored: client(
        "Where the detail calls the store unconfirmed and says how to check it, check it first, and recover, by its recovery or template, only where the store does not hold the credential. Run the recovery it names once what failed the store is resolved, never the same command again, or where it names none, its template with <path> given, where it gives one. A sign-in on macOS can use a keychain file of the profile's own: give its whole gb profile add line again, its --keychain that file, and --force."),
    another_credential_named: client("Run it naming no other credential in the environment, or for gb auth logout a session's own file (GB_CREDENTIALS)."),
    keychain_failed: client('Unlock the keychain and run the command again, or store the secret in a file (--out <path>).'),
    keychain_item_exists: client('Rotate the key the keychain holds (--replaces <keyId>), or store the new one in a file (--out <path>).'),
    keychain_missing: client("Create the profile's keychain, or give its whole gb profile add line again, its --keychain a file that exists, and --force."),
    keychain_unavailable: client(
        "Nothing was changed. Where the keychain's tool did not answer, run the command again once it answers by itself, a keychain that asks a person unlocked before it. Or keep the credential in a file at 0600: a session's by gb auth login --out <path> or a key's by its command's --out, which GB_CREDENTIALS then names, an edge credential's by its own --out. On macOS a keychain file of the profile's own is another way: give its whole gb profile add line again, its --keychain that file, and --force."),
    keys_record_torn: client("Free the disk the record of this machine's keys is on, and run the command again."),
    keys_record_unreadable: client('Make the record of the keys this machine issued, the file it names, readable, then run the command again.'),
    local_secret_invalid: client(
        "Make the local secret it names the user's to read, or remove one that is not one for the CLI to make another; one that could not be made needs its folder the user's to write, on a file system that keeps a file's mode and whose ACLs the system reads."),
    file_unreadable: client('Name a file that exists and the user may read, by the flag or the setting the refusal names, then run the command again.'),
    file_unwritable: client("Make the folder of the file it names the user's to write, with room on its disk, then run the command again."),
    out_exists: client('Name a path that does not exist: a secret goes into a new file, never over one or through a link.'),
    out_folder_not_private: client("Name a path in a folder of the user's alone."),
    out_in_working_tree: client('Name a path outside the working tree, or say --allow-working-tree.'),
    out_mode_not_kept: client('Name a path on a file system that keeps the mode a file is given, 0600, as a local disk does, then run the command again.'),
    out_refused: client('Name a file in a folder that exists, never the stdout.'),
    out_replaced: client('Free the path another process removed or took while the secret was put there, or name another, then run the command again.'),
    out_unverified: client("Name a path in a folder of the user's alone, on a file system whose ACLs the system reads, and run the command again."),
    out_unwritable: client('Name a path in a folder the user may write, on a disk with room, then run the command again.'),
    restart_login: client(
        "Sign in again (createSession) asking the session's use the command takes: the data plane's, or the administrator's under gb --admin."),
    interrupted: client('Follow the job again (gb jobs get <jobId> --wait): it runs on, the wait alone was interrupted.'),
    export_incomplete: client('Run the same command again: the export goes on where it stopped.'),
    document_incomplete: client('Report it to the operator with its detail: the pages the core admitted are not the document whole.'),
    document_plan_invalid: client('Read the plan it names, or remove it to send the document as a new one.'),
    key_not_accepted: client('Call it with a session of its use: an API key calls the data plane alone, and issues no keys, apps or policies.'),
    account_service_none: client(
        'Ask the operator whether the installation has an account service: its description (getSurface) names none, so it has no accounts to call.'),
    anchor_malformed: client(
        "Read the masker's certificates again (getMaskerCertificates); if they stay malformed, report it to the operator: the client seals to no key they do not certify."),
    anchor_signature_invalid: client(
        'Read the certificates again (getMaskerCertificates), and report it to the operator if it stays: a signature that does not verify is never trusted.'),
    anchor_env_mismatch: client("Use the profile of the environment the endpoint serves: the certificates are another environment's."),
    anchor_use_mismatch: client('Report it to the operator: a certificate certifies its key for another use.'),
    anchor_not_yet_valid: client("Set the client's clock right, then ask again: a certificate holds from its start."),
    anchor_expired: client(
        "Set the client's clock right, or ask the operator to renew the masker's certificates, then read them again (getMaskerCertificates)."),
    anchor_kid_mismatch: client('Report it to the operator: the certificate names another key than the one it carries.'),
    anchor_rollback: client('Report it to the operator: the core served certificates older than ones the client verified, which it never takes back.'),
    ...clients(doorSteps(CLIENTS)),
} satisfies Record<string, ClientProblemSpec>);

export type ClientProblemCode = keyof typeof CLIENT_PROBLEMS;

/**
 * THE SDKs' OWN CAUSES whose code's step reads what their refusal does not carry -- an issue, which a refusal made before any request holds
 * none of, or the core's word, which a front's page is not --: each cause's next step, which both SDKs give their refusal of it
 * (GenesysBrainErrorInit.nextStep); and `perhaps_written`, what they say of a write that one of its tries may have made, whatever
 * refused the last. A door that knows more says its own: the CLI a command line's help, the local MCP a tool's input schema.
 */
export const CLIENT_STEPS = Object.freeze({
    no_operation: "Call an operation the client's table holds (OPERATIONS), by its operationId.",
    no_page: 'Walk an operation whose answer is a page of data and nextCursor, by its operationId, and call any other once.',
    input_unknown: 'Call the operation with the inputs it takes alone (OPERATIONS, getSurface): the one at the place the detail names is none of them.',
    input_minted: 'Call the operation without the input the detail names: the client mints it for each call.',
    input_missing: 'Call the operation again with the input the detail names, which it requires.',
    key_not_held: 'Give the key the detail names as a key the client holds, made or loaded by the SDK, never a JWK alone.',
    page_beside_end_user: "Call the operation with a document's page or an end user, never both: a document is its app's.",
    spaces_missing: "Name the Spaces the read reads, 1 to 50 Spaces' ids, the one its envelope binds first.",
    path_off_grammar: 'Give the id the detail names as the core minted it, of the form the detail says.',
    header_off_form: "Give the header's value the detail names as its declaration holds it: visible ASCII, no white space around it, of its grammar.",
    input_off_schema: 'Give the input the detail names as its declared schema holds it, where the detail says it is off (getSurface).',
    input_not_sealed: 'Give the input the detail names in the form the detail says, which its envelope seals.',
    input_not_json: 'Give each input as a JSON value: a text, a number, a truth value, null, or a list or a mapping of them.',
    copies_past_most: 'Copy into one write no more tags of masked reads than the detail says, its content and its records together, and the others into another write.',
    mark_past_width: 'Mark each name within the bytes the detail says, of no control character, or ask without the mark.',
    keyword_unknown: 'Call it with the keywords or the options it takes alone, as its help lists them: the one at the place the detail names is none of them.',
    option_off_form: 'Make the client, or the value the detail names, again with that value in the form the detail says, as its help lists it.',
    document_off_form: "Give the document as the SDK takes it: the members it, its pages and its stop take alone, one page at least, and no end user, a document being its app's.",
    stop_off: "Give back the stop as the SDK gave it (the refusal's document), with the document's pages as they were first given.",
    stop_of_another_document: 'Give back the stop with the sourceDoc it names, or with no sourceDoc.',
    stop_declared_otherwise: 'Give the speaker and the source the stop names, or none.',
    front_unavailable: `Ask a read again later; a ${PERHAPS_WRITTEN}`,
    perhaps_written: `A ${PERHAPS_WRITTEN}`,
    document_unsendable: "Give the document as the detail says: each page's text within its bound and of text a row holds, its numbers, ids and keys of their forms.",
    account_address_off: "Report it to the operator: the address of the account service the core's description gives is none a client sends a credential to.",
    account_no_operation: "Call an operation of the account service by its id, a group and a name as projects.list, from the client's table (ACCOUNT_OPERATIONS).",
    account_no_page: 'Walk an operation of the account service that answers a page of items and next, by its id, and call any other once.',
    account_input_unknown: 'Call the operation with the inputs it takes alone (ACCOUNT_OPERATIONS): the one at the place the detail names is none of them.',
    account_input_off: 'Give the input the detail names in the form the detail says, as the operation declares it (ACCOUNT_OPERATIONS).',
    account_token_missing: "Give the client an account token: a person's access token for the account service's address, or a management key of the account.",
    account_token_off: "Give the account token as it was issued, a person's access token or a management key, with no white space around it: a credential of the core is never sent to the account service.",
    account_refused_token: "Sign in again for the account service's address, or give a management key that is neither revoked nor expired.",
    account_refused_role: 'Ask an administrator of the account for the role the operation takes, or for the change itself.',
    account_refused_missing: 'Check each id against the lists of the account the caller belongs to: one of another account reads as missing.',
    account_refused_state: 'Read what the operation names again, then settle what the detail says, or ask with what was read.',
    account_refused_request: 'Give the operation what the detail says, then call it again.',
    account_refused_rate: "Wait for the answer's Retry-After, then call it again, fewer at once.",
    account_unanswered: 'Ask again once the account service is reachable: read first whether a write was done, since it may have been.',
    account_answer_off: 'Check what answers at the address of the account service, a proxy among them, and whether a write was done, before asking again.',
} satisfies Record<string, string>);

export type ClientCause = keyof typeof CLIENT_STEPS;

/**
 * What the asker of a reply asked in clear and answered masked does next, by each level that forbids its families (each family's `by`): a
 * level only narrows, and is opened where it is set. No refusal: the reply is answered, masked. A path that renders none of it
 * (MODE_UNSUPPORTED) has no step, the families it lets out masked all the same.
 */
export const CLEAR_STEPS = Object.freeze({
    project: "An administrator of the project lets the family out: gb --admin policy set --families '{\"<FAMILY>\":\"on_request\"}' (putPolicy).",
    key: "Ask with a key that may ask the clear: a key's level never changes, so an administrator issues another, gb --admin keys create --clear on_request (createKey).",
    app: 'An administrator lets the app ask the clear: gb --admin apps update <appId> --if-match <revision> --clear on_request (updateApp).',
    host: "An administrator approves the MCP host's app for the clear: gb --admin apps update <appId> --if-match <revision> --approval approved (updateApp).",
} satisfies Record<ExitLevel, string>);

/** The next step of a refusal of a tool's arguments, at both MCP servers: the tool called again by its input schema. */
export const toolArgumentsStep = (tool: string): string => `Call ${tool} again with arguments its input schema holds, as tools/list gives it.`;

/** When a tool's call refused for now may be made again, at both MCP servers: past `wait`, or once a Space's rekeying ends, whose length nobody knows. */
export const againWhen = (code: string, wait: string): string => (code === 'space_rekeying' ? "once the Space's rekeying ends" : `in ${wait}`);

/**
 * What a caller that may search does of a write that may have been made, before another call of the ingest, at both MCP servers. No search finds
 * a write that waits to be indexed: what is found is known, and what is not found is not known to be missing.
 */
export const LOOK_FOR_A_WRITE = 'look for what it says with genesysbrain_search in its Space: found, it need not be written again; not found, it may still be '
    + 'waiting to be indexed, so look again later, or stop and tell your person before any other call of genesysbrain_ingest';

/** What `internal` has a host do at both MCP servers: the table's step names an Idempotency-Key, which no tool of theirs takes. */
export const INTERNAL_AT_A_TOOL = 'Ask again later; if it persists, report it to the operator with its requestId, where the refusal names one.';

/**
 * A refusal of the MCP protocol: its message, which names nothing the host wrote, and the host's next step, the protocol's own, which an
 * MCP server answers in the error's data (`nextStep`) as a tool's refusal says its own.
 */
export type McpRefusal = { readonly message: string; readonly nextStep: string };

const mcp = (message: string, nextStep: string): McpRefusal => Object.freeze({ message, nextStep });

/**
 * The version a request named, as a -32022's data says it back (`requested`, which the revision's schema requires): one of the protocol's
 * form, YYYY-MM-DD, which can hold no name or value of the host's; "" for anything else, a request that names none of that form.
 */
export const versionRequested = (named: unknown): string => (typeof named === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(named) ? named : '');

/** The refusals of the protocol both MCP servers make, each under JSON-RPC's code: a tool by where its name stands, never the name. */
export const MCP_REFUSALS = Object.freeze({
    notJson: mcp('a message that is not JSON', 'Send each message as one JSON object, a JSON-RPC 2.0 request or notification, on a line of its own.'),
    notObject: mcp('a message is one JSON object', 'Send each message as one JSON object, a JSON-RPC 2.0 request or notification: never a list.'),
    notJsonRpc: mcp('a request of JSON-RPC 2.0 says so, with its method', 'Send the request with "jsonrpc": "2.0", its method and its id.'),
    id: mcp("a request's id is a string or a finite number", 'Send the request again with an id that is a string or a finite number.'),
    initialize: mcp(`a request of MCP ${MCP_REVISION} takes no initialize, which opens an older revision`,
        `Send no initialize: each request carries its _meta, and server/discover describes the server. To open an older revision, send an initialize that names ${MCP_REVISION} `
        + 'neither in its _meta nor in its MCP-Protocol-Version.'),
    opening: mcp('an initialize names the protocol version it asks for, params.protocolVersion',
        `Send initialize again with params.protocolVersion, the revision the host speaks: ${MCP_OLDER_REVISIONS.join(', ')} are served, and any other is answered with the first.`),
    meta: mcp(`the request's _meta lacks its protocol version, ${MCP_REVISION} here, or its client's capabilities`,
        `Send the request again with its _meta naming io.modelcontextprotocol/protocolVersion, ${MCP_REVISION}, and io.modelcontextprotocol/clientCapabilities; a host of an `
        + 'older revision sends initialize first.'),
    version: mcp(`unsupported protocol version: this server speaks MCP ${MCP_REVISIONS.join(', ')}`,
        `Send the request again in a version the error's data lists as supported: ${MCP_REVISION} as its _meta names it, an older one opened with initialize.`),
    method: mcp('no such method', 'Call a method this server answers: server/discover, tools/list or tools/call.'),
    olderMethod: mcp('no such method', 'Call a method this server answers: initialize, ping, tools/list or tools/call.'),
    tool: mcp('params.name names no tool of this server', 'Call a tool by a name tools/list lists.'),
} satisfies Record<string, McpRefusal>);

/**
 * The codes the boundary answers on any operation, before its route or around it (services/core/src/http/server.ts). Described once, in
 * the common response components.responses.BoundaryProblem, whose x-gb-errors is this list, which every operation of the core's planes
 * names at its default (declaration.ts, operations/shared.ts); the gate holds both (tools/surface/gate.ts).
 */
export const BOUNDARY_CODES = Object.freeze([
    'not_found', 'method_not_allowed', 'expectation_failed', 'invalid_request', 'unstorable_text', 'unsupported_media_type', 'body_too_large',
    'body_too_complex', 'malformed_body', 'request_timeout', 'deadline_exceeded', 'internal',
] as const satisfies readonly ProblemCode[]);

/**
 * The codes the edge answers on any of its operations, before its route or around it (services/masker/src/edge/). Described once, in the
 * common response components.responses.EdgeProblem, whose x-gb-errors is this list, which every operation of the edge names at its
 * default; the gate holds both (tools/surface/gate.ts).
 */
export const EDGE_CODES = Object.freeze([
    'not_found', 'method_not_allowed', 'expectation_failed', 'invalid_request', 'unsupported_media_type', 'body_too_large', 'body_too_complex',
    'malformed_body', 'rate_limited', 'unavailable', 'deadline_exceeded', 'internal',
] as const satisfies readonly ProblemCode[]);

/**
 * Codes that do not travel on the wire, each with what the wire says in its place: another code, an issue of
 * invalid_request, or none.
 */
export const NOT_ON_THE_WIRE: Readonly<Record<string, string>> = Object.freeze({
    invalid_body: 'invalid_request',
    cluster_not_found: 'space_not_found',
    cluster_rekeying: 'space_rekeying',
    no_project: 'an issue of invalid_request, on the internal routes, where the project is still a header',
    one_space_a_write: 'an issue of invalid_request, on the internal routes',
    no_scope: 'an issue of invalid_request',
    malformed_space_id: 'an issue of invalid_request',
    unsupported_field: 'an issue of invalid_request',
    invalid_cursor: 'an issue of invalid_request',
    malformed_subject: 'an issue of invalid_request',
    unknown_field: 'an issue of invalid_request, of ?fields=',
    consent_invalid: 'an issue of invalid_request, at the edge',
    repeated_field: 'an issue of invalid_request, at the edge: a Host or an Authorization field sent twice',
    malformed_parameter: "an issue of invalid_request: a path's or a query's parameter outside its grammar",
    unknown_parameter: 'an issue of invalid_request: a query parameter the route does not declare',
    repeated_parameter: 'an issue of invalid_request: a query parameter given twice',
    query_too_long: 'an issue of invalid_request: a query past the boundary\'s bound',
    no_host: 'an issue of invalid_request: an HTTP/1.1 request with no Host (RFC 9112, 3.2), its connection closed',
    want_not_served: 'none: a search answers each of its wants, its rows, an answer and its reason',
    // The end user's: three issues the core alone writes, and a failure of its own; end_user_of_a_key is an issue on the wire at the edge too.
    malformed_end_user: 'an issue of invalid_request: GB-End-User outside its form',
    end_user_required: "an issue of invalid_request: an API key's request that names no end user where its route needs one",
    end_user_with_a_page: "an issue of invalid_request: GB-End-User beside a page's provenance, whose document is its app's",
    end_user_id_outside_its_form: "none: a failure of the core's own, an end user's id it minted outside its form, answered internal",
    end_user_of_a_key: 'an issue of invalid_request, on the wire wherever GB-End-User comes with a credential no API key holds, at the edge before any call',
});

/**
 * A path into a JSON document as a JSON Pointer (RFC 6901): each segment escaped, '' for the document itself. The one
 * grammar of a path a refusal names, on the wire (an issue's `path`) and in a job's row (a refused job's `paths`), built
 * here alone.
 */
export function jsonPointer(segments: readonly PropertyKey[]): string {
    return segments.map((segment) => `/${String(segment).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

/** A schema's issue as zod hands it, in either of its APIs: its path, its code, its message, and the fields two codes carry. */
export type SchemaIssueText = {
    readonly path: readonly PropertyKey[];
    readonly code: string;
    readonly message: string;
    readonly keys?: readonly string[];
    readonly options?: readonly unknown[];
    readonly received?: unknown;
};

/** An issue of a body as a refusal names it: its JSON Pointer, its code, the schema's words, and a member its object does not declare by its place. */
export type NamedSchemaIssue = { readonly path: string; readonly code: string; readonly message: string; readonly position?: number };

/** An issue's message where a query's pair names no parameter the operation declares: the pair by its place, never its name. */
export const unknownParameter = (position: number): string => `the query's pair ${atPlace(position)}, names no parameter of the operation`;

/** An issue's message where an object holds a member it does not declare: the member by its place among the object's, never its name. */
export const unknownMember = (position: number): string => `the member ${atPlace(position)}, is none the object declares`;

/** The value at `path` in a parsed body, an object's own member at each step; undefined where it holds none. */
function valueAt(body: unknown, path: readonly PropertyKey[]): unknown {
    let at = body;
    for (const segment of path) at = at !== null && typeof at === 'object' && Object.hasOwn(at, segment) ? (at as Record<PropertyKey, unknown>)[segment] : undefined;
    return at;
}

/**
 * A schema's issues, of the parse of `body`, as a refusal names them: each by its JSON Pointer, its code and the schema's words, never the
 * request's, which zod writes into the messages of unknown keys and of an enum's value (node_modules/zod/v3/locales/en.js); a member its
 * object does not declare an issue of its own, by its place among that object's members. The ingest's contract and the boundary take it.
 */
export function schemaIssueList(issues: readonly SchemaIssueText[], body: unknown): NamedSchemaIssue[] {
    return issues.flatMap((issue): NamedSchemaIssue[] => {
        const path = jsonPointer(issue.path);
        if (issue.code === 'unrecognized_keys') {
            const members = Object.keys(valueAt(body, issue.path) ?? {});
            return (issue.keys ?? []).map((key) => members.indexOf(key)).map((position) => ({ path, code: issue.code, message: unknownMember(position), position }));
        }
        const echoes = issue.code === 'invalid_enum_value' && issue.received !== undefined && issue.message.includes(String(issue.received)) && String(issue.received) !== '';
        const message = echoes ? `Invalid enum value. Expected ${(issue.options ?? []).map((option) => `'${String(option)}'`).join(' | ')}` : issue.message;
        return [{ path, code: issue.code, message }];
    });
}

/** The problem type of a code: /v1/problems/<code>, a path resolved against the request's URI. */
export function problemType(code: string): string {
    return `/v1/problems/${code}`;
}

/** The members of a problem a refusal of `code` answers, before its extras: its code's next step among them, at the core and at the edge. */
export function problemOf(code: ProblemCode): {
    readonly type: string; readonly title: string; readonly status: number; readonly code: string; readonly action: Action; readonly retryable: boolean; readonly nextStep: string;
} {
    const known = PROBLEMS[code];
    return { type: problemType(code), title: known.title, status: known.status, code, action: known.action, retryable: known.retryable, nextStep: known.nextStep };
}
