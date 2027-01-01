// The administration of a project: its keys, its apps, its people, its settings, its policy, its identities' classes, a person's erasure and
// the deletions of a document, a Space and the project, which an administrator writes with the administrator's session and a key never does;
// and the masker's certificates. Each operation's unit is its x-gb-unit.
//
// THE WRITERS OF THE DELEGATION -- a key issued, rotated or adopted -- take their caller's lock, shared, and what ends a subject's right to it
// -- the keys they hold revoked at once, the end of their grant -- takes that subject's, exclusive, the caller read before: a key is never born
// after its holder lost the administration. 5 statements and 8 round trips each, a rotation 6 and 10. A person is named in the body by the
// subject the identity provider gives them. An administrator lists the identities at the edge too, its data session's REST child the
// credential, in clear in the masker's TLS (edgeListIdentities).

import { z } from '../zod.ts';
import type { Operation, Parameter } from '../model.ts';
import { param } from '../parameters.ts';
import { DryRunResult, EncryptedReply, RenderedReply } from '../schemas/common.ts';
import { ERASURE_STATES, ErasureAccepted, ErasureConfirmationRequest, ErasurePage, ErasureProposal, ErasureProposalRequest, ErasureRecipients, ErasureState } from '../schemas/erasures.ts';
import {
    AdoptionRequest, ApiKey, ApiKeyCreate, ApiKeyCreated, ApiKeyPage, App, AppCreate, AppPage, AppUpdate, ClosingGrant, ClosingGrantCreate, ClosingGrantPage, KeyAdopted,
    KeyRevocation, KeyRevocationResult, Policy, PolicyUpdate,
} from '../schemas/keys.ts';
import { Certificates } from '../schemas/oauth.ts';
import {
    EdgeIdentityList, EdgeIdentityListRequest, IdentityClasses, IdentityLink, IdentityList, IdentityListRequest, IdentityPair, IdentityUnmerge, IdentityUnmergeRemoval,
} from '../schemas/identities.ts';
import { Administrator, AdministratorPage, CATEGORIES_WITHOUT_A_READER, MASKING_PROFILE, Member, MemberPage, Person, ProjectSettings, ProjectUpdate, RECORD_EXTRACTION, Removal } from '../schemas/projects.ts';
import { REQUEST_PROOF_CODES, boundaryProblem, edgeProblem, etag, json, noStore, problems, projection } from './shared.ts';

/**
 * What every administration route answers besides its own: the proof, the credential and the administrator refused, and 503 unavailable,
 * a failure of its statements a retry may answer -- each reads its caller in a statement, whose transient failure it answers so
 * (services/core/src/http/answers.ts, statementFailure). An operation that names these lists 503 among its responses.
 */
const ADMINISTERED = [
    ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'unavailable',
] as const;

const dryRunAnswer = { description: 'dryRun=true: validated, authenticated and authorized, nothing written.', content: json(DryRunResult) };

const ifMatch = (): Parameter => ({
    name: 'If-Match',
    in: 'header',
    required: false,
    description: "Required by the route: without it 428 if_match_required, which the route decides and not the boundary; with an old revision, 412 revision_mismatch.",
    schema: z.string(),
});

const administration = {
    'x-gb-plane': 'core',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound-session',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-mcp': false,
} as const;

/** What a key's administrator does for an agent of another scope: the key operations' next step, and a rotation's scope_changed message. */
export const KEY_SCOPE_FIXED = "A key's cones, operations and levels never change, and its heirs inherit them: for another scope, a narrower one among "
    + 'them, issue a new key (createKey), then revoke the old one (revokeKey).';

export const listKeys: Operation = {
    ...administration,
    method: 'get',
    path: '/v1/projects/{projectId}/keys',
    operationId: 'listKeys',
    tags: ['keys'],
    summary: "The project's keys, never their secrets.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page.', content: json(ApiKeyPage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb keys list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': KEY_SCOPE_FIXED,
    'x-gb-errors': ['invalid_request', ...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const createKey: Operation = {
    ...administration,
    method: 'post',
    path: '/v1/projects/{projectId}/keys',
    operationId: 'createKey',
    tags: ['keys'],
    summary: "Issues an API key bound to the client key the request presents and proves. With replaces, rotates it: its holder alone.",
    description: "An administrator's bound session alone, the administrator's session; a key issues no keys. The proofs are "
        + "verified before any statement; then the delegation's protocol: the subject's shared lock, and after the wait, on a "
        + "new snapshot, the INSERT ... SELECT conditioned on the session key's thumbprint, on the administrator's facts and on each "
        + 'Space of both its cones being a live Space of the project -- spaces, where it writes and reads its own rows, and readSpaces, where it '
        + 'also reads what is published, by people, by other agents and by its own app, at readClear --: one that is not, 404 space_not_found, '
        + 'its positions in spaces in '
        + 'spacePositions and in readSpaces in readSpacePositions, nothing written, an end refused before it; listSpaces names the live ones. The '
        + 'secret is shown once: the same operation asked again answers the same 201 without it. With replaces the key is rotated, its lineage '
        + 'inherited with both cones and levels, a Space of its read cone gone since dropped and named in readSpacesDropped; another scope '
        + 'named is 400 scope_changed, its message the next step. Another administrator is 403 '
        + 'key_not_held, and adopts it. With dryRun=true, what the issue or the rotation reads -- the caller, the operation asked again, '
        + 'the key it replaces, the app, the end, the Spaces -- read in one statement and answered as its write, in its order, else 200; '
        + 'nothing written either way.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey'), param('DryRun')],
    requestBody: { required: true, content: json(ApiKeyCreate) },
    responses: {
        '200': dryRunAnswer,
        '201': { description: 'The key.', headers: noStore(), content: json(ApiKeyCreated) },
        ...problems('400', '401', '403', '404', '409', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb keys create',
    'x-gb-cli-output': { '201': projection('apiKey') },
    'x-gb-round-trips': "5 statements, 8 round trips: the session read, which gives the subject; BEGIN, the subject's shared lock, the conditioned INSERT ... SELECT after the wait, COMMIT. A rotation 6 and 10: the old key locked and read first, its instant read after that lock, then the INSERT ... SELECT that shortens or revokes it. A Space no live one of the project refused at the same cost, the INSERT ... SELECT saying why. A dry run, 1 statement and 2 round trips: the session, the app and the Spaces read together",
    'x-gb-next-step': KEY_SCOPE_FIXED,
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'key_not_found', 'app_not_found',
        'space_not_found', 'key_already_replaced', 'idempotency_key_reused', 'key_not_held', 'admin_session_required',
    ],
    'x-gb-session-use': 'admin',
};

export const getKey: Operation = {
    ...administration,
    method: 'get',
    path: '/v1/projects/{projectId}/keys/{keyId}',
    operationId: 'getKey',
    tags: ['keys'],
    summary: "A key's metadata.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('KeyId'), param('RequestProof')],
    responses: { '200': { description: 'The key.', content: json(ApiKey) }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb keys get',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': KEY_SCOPE_FIXED,
    'x-gb-errors': [...ADMINISTERED, 'key_not_found'],
    'x-gb-session-use': 'any',
};

export const revokeKey: Operation = {
    ...administration,
    method: 'delete',
    path: '/v1/projects/{projectId}/keys/{keyId}',
    operationId: 'revokeKey',
    tags: ['keys'],
    summary: 'Revokes a key and its whole lineage, in force from the next request.',
    description: "Ends, in one statement, every key of the key's app and lineage not revoked yet -- the key a rotation replaced, in its "
        + "overlap or past it, its heir, an adoption's key --, the rows locked in key order, an audit line for each key not ended yet; their "
        + 'jobs still queued are refused at their commit (credential_revoked). Another write of the lineage committed while it waited -- a '
        + "rotation, an adoption, another revocation, the holder's kill, the app's removal --: nothing written, 503 unavailable. Asked again "
        + 'it ends what is left, the heir too, and a lineage revoked already answers the same 204, so the revocation is repeatable '
        + '(x-gb-repeatable): the SDKs and the CLI send it again on that 503 within their retries, and any other caller asks again until the 204.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('KeyId'), param('RequestProof')],
    responses: { '204': { description: 'Revoked with its lineage, or revoked already: the same answer.' }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-repeatable': true,
    'x-gb-cli': 'gb keys revoke',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': KEY_SCOPE_FIXED,
    'x-gb-errors': [...ADMINISTERED, 'key_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const adoptKey: Operation = {
    ...administration,
    method: 'post',
    path: '/v1/projects/{projectId}/keys/{keyId}/adoptions',
    operationId: 'adoptKey',
    tags: ['keys'],
    summary: "A live key adopted by another administrator: a new key under the adopter's custody, and the old one revoked at once, with no overlap.",
    description: "The administrator's session alone, with the request proof. The body carries the agent's new client key "
        + "and its proof: the adopter never reuses the material of whoever held the key. The new key names the old one "
        + '(replaces): a second adoption, or a rotation of the old key, is 409 key_already_replaced with its heir. It '
        + "inherits the old key's cones and levels: its write cone each a live Space of the project, one that is not 404 space_not_found, its "
        + "positions in the key's spaces in spacePositions, nothing written; its read cone without a Space gone since, named in readSpacesDropped. "
        + 'The secret is shown once. The jobs still queued under the old key do not write at their commit (refused, credential_revoked); '
        + "revoking either key later ends both, the lineage's.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('KeyId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(AdoptionRequest) },
    responses: {
        '201': { description: 'The new key, and the old one revoked (replaced).', headers: noStore(), content: json(KeyAdopted) },
        ...problems('400', '401', '403', '404', '409', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb keys adopt <keyId>',
    'x-gb-cli-output': { '201': projection('apiKey') },
    'x-gb-round-trips': "5 statements, 8 round trips: the session read, which gives the subject; BEGIN, the adopter's shared lock, the new key's INSERT ... SELECT with the old one locked and revoked in the same statement after the wait, COMMIT",
    'x-gb-next-step': KEY_SCOPE_FIXED,
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'key_not_found', 'space_not_found',
        'key_already_replaced', 'idempotency_key_reused', 'admin_session_required',
    ],
    'x-gb-session-use': 'admin',
};

export const revokeKeysHeldBy: Operation = {
    ...administration,
    method: 'post',
    path: '/v1/projects/{projectId}/key-revocations',
    operationId: 'revokeKeysHeldBy',
    tags: ['keys'],
    summary: 'Revokes at once every key a subject holds in the project.',
    description: 'A heldBy with a NUL or an unpaired surrogate is refused at the HTTP boundary, 400 unstorable_text, before the route reads '
        + "it. One its schema admits is read as a session's subject: one no row can hold -- blank, or past 2,048 bytes of UTF-8 -- answers "
        + 'revoked 0 after the caller is verified and before the lock. The lock is taken only once the caller\'s session, its thumbprint and '
        + "its administrator's facts hold. Asked again, it revokes again, the keys issued since included.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: { required: true, content: json(KeyRevocation) },
    responses: {
        '200': { description: 'How many keys it revoked.', content: json(KeyRevocationResult) },
        ...problems('400', '401', '403', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb keys revoke --held-by <subject>',
    'x-gb-round-trips': "5 statements, 8 round trips: the caller's session read with its thumbprint and its administrator's facts before the lock; BEGIN, the named subject's exclusive lock, the UPDATE of the keys it holds after the wait, the caller verified again, COMMIT",
    'x-gb-next-step': 'A key issued to the subject after it is revoked only by asking it again; an agent that called with a revoked key needs another (createKey).',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const listApps: Operation = {
    ...administration,
    method: 'get',
    path: '/v1/projects/{projectId}/apps',
    operationId: 'listApps',
    tags: ['apps'],
    summary: "The project's apps.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page.', content: json(AppPage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb apps list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Read on by nextCursor; change an app with updateApp, its revision in If-Match, and issue its keys under its appId (createKey).',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const createApp: Operation = {
    ...administration,
    method: 'post',
    path: '/v1/projects/{projectId}/apps',
    operationId: 'createApp',
    tags: ['apps'],
    summary: "Registers an app: the third level that can forbid the clear text, with its limits.",
    description: "The administrator's session and its request proof. Asked again with the same Idempotency-Key and the same body, the "
        + 'same 201, the app of the first time, for as long as it lives; another body under the key, or the app removed since, 422 '
        + 'idempotency_key_reused: the key can make it no more.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey'), param('DryRun')],
    requestBody: { required: true, content: json(AppCreate) },
    responses: {
        '200': dryRunAnswer,
        '201': { description: 'The app.', content: json(App) },
        ...problems('400', '401', '403', '404', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb apps create',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Issue its keys under the appId it answers (createKey); an mcp_client's host reads masked until an administrator approves it for "
        + 'the clear (updateApp).',
    'x-gb-errors': ['invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'idempotency_key_reused', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const getApp: Operation = {
    ...administration,
    method: 'get',
    path: '/v1/projects/{projectId}/apps/{appId}',
    operationId: 'getApp',
    tags: ['apps'],
    summary: 'An app.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('AppId'), param('RequestProof')],
    responses: { '200': { description: 'The app.', content: json(App) }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb apps get',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Change it with updateApp, its revision in If-Match, or remove it with its keys (deleteApp).',
    'x-gb-errors': [...ADMINISTERED, 'app_not_found'],
    'x-gb-session-use': 'any',
};

export const updateApp: Operation = {
    ...administration,
    method: 'patch',
    path: '/v1/projects/{projectId}/apps/{appId}',
    operationId: 'updateApp',
    tags: ['apps'],
    summary: "Changes an app's policy or limits, or approves an MCP host's for the clear, with If-Match on its revision.",
    description: "The administrator's session and its request proof. An approval's change writes its line of the audit log in the same statement, the "
        + 'state before and after, kept as long as the project; the same approval asked again, or by another update first, writes none.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('AppId'), param('RequestProof'), ifMatch()],
    requestBody: { required: true, content: json(AppUpdate) },
    responses: { '200': { description: 'The app.', content: json(App) }, ...problems('400', '401', '403', '404', '412', '428', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb apps update',
    'x-gb-round-trips': "1 statement, 2 round trips: the app's row locked and read first, then written with its audit line and an approval's; a name "
        + "changed counted, last, on its project's row of the identity steps, held to the commit and waited for behind a deletion's or a step's "
        + 'transaction that holds it',
    'x-gb-next-step': "Name the revision it answers in the next update's If-Match; after a 412, read the app again (getApp) before changing it.",
    'x-gb-errors': ['invalid_request', 'if_match_required', 'revision_mismatch', ...ADMINISTERED, 'app_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const deleteApp: Operation = {
    ...administration,
    method: 'delete',
    path: '/v1/projects/{projectId}/apps/{appId}',
    operationId: 'deleteApp',
    tags: ['apps'],
    summary: 'Removes an app and revokes its keys, in the same transaction.',
    description: "One statement: the app's tombstone from its administrator, every key of the app not revoked yet revoked from the tombstone, and "
        + "its audit line. Asked again it finds the app removed -- no key revoked, no line written -- and answers the same 204, so the removal "
        + 'is repeatable (x-gb-repeatable): the SDKs and the CLI send it again on a retryable answer or a lost one within their retries, and any '
        + 'other caller asks again until the 204.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('AppId'), param('RequestProof')],
    responses: { '204': { description: 'Removed, or removed already: the same answer.' }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': '4-bis/1',
    'x-gb-idempotency': 'none',
    'x-gb-repeatable': true,
    'x-gb-cli': 'gb apps delete',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'An agent that called with one of its keys needs a key of another app (createApp, createKey).',
    'x-gb-errors': [...ADMINISTERED, 'app_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const updateProject: Operation = {
    ...administration,
    method: 'patch',
    path: '/v1/projects/{projectId}',
    operationId: 'updateProject',
    tags: ['projects'],
    summary: `Sets a project's settings, one at least: its records' switch, and its masking profile, the categories of personal data its masking leaves in clear; ${CATEGORIES_WITHOUT_A_READER} are offered without a reader in this version.`,
    description: "Whoever administers the project alone -- its owner, or the holder of a live grant --, with the administrator's session "
        + "and its request proof; a member of a Space who administers nothing is 403 operation_not_permitted, another caller 403 not_a_member. "
        + 'One statement writes what the change names, conditioned on that session, with its audit line, and a new version of the masking '
        + 'profile with a line of its own that keeps the profile before and after it for as long as the project lives; the last write wins. '
        + RECORD_EXTRACTION + ' ' + MASKING_PROFILE,
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: { required: true, content: json(ProjectUpdate) },
    responses: { '200': { description: "The project's settings.", content: json(ProjectSettings) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': 'IR-2',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb projects update',
    'x-gb-round-trips': "1 statement, 2 round trips: the records' switch alone. A change of the masking profile 4 statements and 6 round trips, in a "
        + "transaction: BEGIN, the project's row locked by the statement that reads the caller, the change with its audit lines, COMMIT; 6 and 10 "
        + "where it withholds versions, their words marked by a statement of their own and the answers resting on them retired by another; a caller "
        + 'who administers nothing 3 and 4.',
    'x-gb-next-step': 'The switch moves no version already written and a change of the masking profile masks from the next write on: send again (ingestMemory) a '
        + 'document whose versions ran while records were off to have its records, and those whose versions a change withheld, as many as its answer counts, to have '
        + 'them masked under the profile then.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

const people = { ...administration, tags: ['people'], security: [{ session: [] }], 'x-gb-unit': 'people', 'x-gb-idempotency': 'none' } as const;

const named = { required: true, content: json(Person) } as const;

/** What a subject no row can hold is answered, on the four writes. */
const UNSTORABLE = 'A subject no row can hold is 400 before any statement: invalid_request, or unstorable_text for a NUL or an unpaired surrogate.';

/** What an add does with a person there, and with one removed: both adds' words. */
const ASKED_AGAIN = 'Asked again it answers the entry that is there and writes nothing; after a removal it writes a new one, with who and when. The person '
    + `need not have signed in. ${UNSTORABLE}`;

/** What a list's cursor is: both lists' words. */
const CURSOR = 'A page after another by its nextCursor, which names a position and no one; a cursor whose position the list does not hold is 400 '
    + 'invalid_request, its issue invalid_cursor.';

/** What both adds cost: the statement, and a read where a person is added twice at once. */
const ADD_COST = '1 statement, 2 round trips; an add that waited on another add of the person reads the entry it made, 2 and 4';

export const listAdministrators: Operation = {
    ...people,
    method: 'get',
    path: '/v1/projects/{projectId}/administrators',
    operationId: 'listAdministrators',
    summary: 'Who administers the project: its owner, then the holders of a grant in force, by their subject.',
    description: CURSOR,
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page.', content: json(AdministratorPage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb administrators list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Read on by nextCursor; grant the administration with addAdministrator, and end a grant, never the owner's, with removeAdministrator.",
    'x-gb-errors': ['invalid_request', ...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const addAdministrator: Operation = {
    ...people,
    method: 'post',
    path: '/v1/projects/{projectId}/administrators',
    operationId: 'addAdministrator',
    summary: "Grants a person the project's administration.",
    description: `${ASKED_AGAIN} The owner administers the project always: an add of the owner answers the owner's entry and writes nothing.`,
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: named,
    responses: { '200': { description: "The person's entry.", content: json(Administrator) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb administrators add <subject>',
    'x-gb-round-trips': ADD_COST,
    'x-gb-next-step': "The person administers the project from its commit with the administrator's session she signs in for (createSession, use "
        + 'admin); removeAdministrator ends the grant.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const removeAdministrator: Operation = {
    ...people,
    method: 'post',
    path: '/v1/projects/{projectId}/administrator-removals',
    operationId: 'removeAdministrator',
    summary: "Ends a person's grant of the project's administration: from its commit no key the person holds in the project holds.",
    description: "An administrator may remove another, and themself. The owner administers the project always: 409 owner_not_removable, nothing written. "
        + 'None of the keys the person holds is revoked, so that another administrator may adopt one (adoptKey); given the administration again, the '
        + "person's keys of before hold nowhere, and those made after do. Asked again, it answers that it removed nothing. The lock is taken only once the "
        + `caller's session, its thumbprint and its administrator's facts hold. ${UNSTORABLE}`,
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: named,
    responses: { '200': { description: 'Whether it ended a grant.', content: json(Removal) }, ...problems('400', '401', '403', '404', '409', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb administrators remove <subject>',
    'x-gb-round-trips': "5 statements, 8 round trips: the caller's session read with its thumbprint and its administrator's facts before the lock; BEGIN, the person's exclusive lock, the end of the grant after the wait, the caller verified again, COMMIT",
    'x-gb-next-step': 'An agent that called with one of her keys needs it adopted by another administrator (adoptKey); revokeKeysHeldBy revokes the rest.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'owner_not_removable', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const listMembers: Operation = {
    ...people,
    method: 'get',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/members',
    operationId: 'listMembers',
    summary: 'The members of a Space, by their subject.',
    description: CURSOR,
    parameters: [param('ProjectId'), param('SpaceId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page.', content: json(MemberPage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb members list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Read on by nextCursor; add a person with addMember, and remove one with removeMember.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'space_not_found'],
    'x-gb-session-use': 'any',
};

export const addMember: Operation = {
    ...people,
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/members',
    operationId: 'addMember',
    summary: 'Adds a person to a Space, which they read and write from then on.',
    description: ASKED_AGAIN,
    parameters: [param('ProjectId'), param('SpaceId'), param('RequestProof')],
    requestBody: named,
    responses: { '200': { description: "The person's entry.", content: json(Member) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb members add <subject>',
    'x-gb-round-trips': ADD_COST,
    'x-gb-next-step': "She names the Space by its spaceId in her calls, with her data plane's session (createSession); removeMember ends the membership.",
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'space_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const removeMember: Operation = {
    ...people,
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/member-removals',
    operationId: 'removeMember',
    summary: 'Removes a person from a Space: from its commit they read and write it no more, unless they administer the project.',
    description: "A write of theirs at its commit commits before the removal or is refused; their pages in the queue end at their first stage. Asked again, it "
        + `answers that it removed nothing. ${UNSTORABLE}`,
    parameters: [param('ProjectId'), param('SpaceId'), param('RequestProof')],
    requestBody: named,
    responses: { '200': { description: 'Whether it ended a membership.', content: json(Removal) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb members remove <subject>',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Where she administers the project she still reads the Space until that ends too (removeAdministrator); addMember gives it back to her.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'space_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

const closing = { ...administration, tags: ['closing-grants'], security: [{ session: [] }], 'x-gb-unit': 'closing' } as const;

/** Who gives, lists and deletes a closing grant: the three operations' words. */
const CLOSING_CALLERS = "Its owner or an administrator alone: a member of a Space who administers nothing is 403 operation_not_permitted, another person 403 "
    + 'not_a_member; a key never.';

/** What a closing grant's write does, and with whom: the creation's and the deletion's words, of what each does to the row. */
const closingWritten = (act: string) => "The administrator's session and its request proof, the caller read first; then one statement, behind the caller's "
    + `own lock, their session and their grant read again, ${act} the row and writes its line of the audit log, who and when, or nothing.`;

export const createClosingGrant: Operation = {
    ...closing,
    method: 'post',
    path: '/v1/projects/{projectId}/closing-grants',
    operationId: 'createClosingGrant',
    summary: "Gives a closing grant, the project's owner or an administrator alone: writers of the project, apps or keys, whose proofs close each other's "
        + 'statements, of one type or in one Space.',
    description: `${CLOSING_CALLERS} A grant names writers, an app by its id or a key by its lineage, which every rotation and adoption keeps, whose `
        + "proofs close each other's statements of its scope, a type of the project's catalog or a live Space of it. "
        + `${closingWritten('writes')} Each writer an app of the project not removed or a key's lineage of it, and the scope the catalog's or live: else 404, `
        + 'its member named, nothing written. Asked again with the same Idempotency-Key and the same body, the same 201, the grant of the first time, '
        + 'while it stands; another body under the key, 422 idempotency_key_reused; once the grant is deleted, the key names nothing.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(ClosingGrantCreate) },
    responses: {
        '201': { description: 'The grant.', content: json(ClosingGrant) },
        ...problems('400', '401', '403', '404', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb closing-grants create',
    'x-gb-round-trips': "2 statements, 4 round trips: the caller's session read with its thumbprint and its administrator's facts; the grant written "
        + "behind the caller's own lock, their session and grant read again, each writer and the scope held to the project, with its audit line. A "
        + 'creation that waited on another of its operation reads the grant that one made, 3 and 6; a caller refused, 1 statement and 2 round trips',
    'x-gb-next-step': "List the project's grants with listClosingGrants, and end this one by the grantId it answers (deleteClosingGrant).",
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'idempotency_key_reused', 'admin_session_required',
        'app_not_found', 'key_not_found', 'type_not_found', 'space_not_found',
    ],
    'x-gb-session-use': 'admin',
};

export const listClosingGrants: Operation = {
    ...closing,
    method: 'get',
    path: '/v1/projects/{projectId}/closing-grants',
    operationId: 'listClosingGrants',
    summary: "The project's closing grants, for its owner or an administrator, by their ids: each with its writers, its scope and who gave it.",
    description: `${CLOSING_CALLERS} A page after another by its nextCursor, a grant's id.`,
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page.', content: json(ClosingGrantPage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb closing-grants list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Read on by nextCursor; give a grant with createClosingGrant, and end one by its grantId (deleteClosingGrant).',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const deleteClosingGrant: Operation = {
    ...closing,
    method: 'delete',
    path: '/v1/projects/{projectId}/closing-grants/{grantId}',
    operationId: 'deleteClosingGrant',
    summary: "Deletes a closing grant, which ends it, the project's owner or an administrator alone.",
    description: `${CLOSING_CALLERS} ${closingWritten('deletes')} No tombstone stays: its audit lines keep who gave it, who deleted it and when. `
        + 'A grant the project does not hold, or holds no more, 404 closing_grant_not_found.',
    parameters: [param('ProjectId'), param('ClosingGrantId'), param('RequestProof')],
    responses: { '204': { description: 'Deleted.' }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb closing-grants delete',
    'x-gb-round-trips': "2 statements, 4 round trips: the caller's session read with its thumbprint and its administrator's facts; the grant deleted "
        + "behind the caller's own lock, their session and grant read again, with its audit line. A caller refused, 1 statement and 2 round trips",
    'x-gb-next-step': "Its writers' proofs close each other's statements no more under it; give another with createClosingGrant.",
    'x-gb-errors': [...ADMINISTERED, 'closing_grant_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const getPolicy: Operation = {
    ...administration,
    method: 'get',
    path: '/v1/projects/{projectId}/policy',
    operationId: 'getPolicy',
    tags: ['policy'],
    summary: "A project's policy of the clear: its switches, a family of tags' exit each and a name's release to a model.",
    description: 'Whoever administers the project alone -- its owner, or the holder of a live grant --, with either session and its request '
        + 'proof; a member of a Space who administers nothing is 403 operation_not_permitted, another caller 403 not_a_member, an API key '
        + "401 by its bearer's prefix before any statement. A family no administrator set is on_request, and a name's release forbidden.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof')],
    responses: { '200': { description: 'The policy.', content: json(Policy) }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': 'policy',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb policy get',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Set a family's exit or a name's release with putPolicy; a key's and an app's levels may narrow it further (createKey, updateApp).",
    'x-gb-errors': [...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const putPolicy: Operation = {
    ...administration,
    method: 'put',
    path: '/v1/projects/{projectId}/policy',
    operationId: 'putPolicy',
    tags: ['policy'],
    summary: "Sets a project's switches: a family's exit each, which only narrows what a reply asked in clear may leave in clear, and a name's release to a model.",
    description: "Whoever administers the project alone, with the administrator's session and its request proof; the data plane's session is "
        + "403 admin_session_required, the change's statement having written nothing; an API key 401 by its bearer's prefix before any "
        + "statement. One statement sets each level named, conditioned on that session: a family's row written even at its defaults, with "
        + "an audit line where a level changes, exit_switch_changed for an exit and release_switch_changed for a release, and none where it "
        + "does not; two changes at once each write their own, the statement run again for a row the other made first. A release named of a "
        + "family that is not a name's is 400 invalid_request. Answers the policy: each level named as the change set it, the others as the "
        + "change's statement found them, which a change made at the same time may have moved since.",
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: { required: true, content: json(PolicyUpdate) },
    responses: { '200': { description: 'The policy: each level named as the change set it, the others as the change\'s statement found them.', content: json(Policy) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-unit': 'policy',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb policy set',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "A key's level and its app's may still keep masked what the project lets out (createKey, updateApp); read the policy again with getPolicy.",
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const getMaskerCertificates: Operation = {
    method: 'get',
    path: '/v1/masker/certificates',
    operationId: 'getMaskerCertificates',
    tags: ['masker'],
    summary: "The gbkey/1 certificates of the masker's two keys and the root's revocation, served as a transport: the client verifies them with its anchor.",
    security: [],
    responses: { '200': { description: 'The certificates.', headers: etag(), content: json(Certificates) }, ...boundaryProblem() },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/1',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'none',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb masker certificates',
    'x-gb-mcp': false,
    'x-gb-round-trips': '0 statements',
    'x-gb-next-step': "Verify them with the installation's anchor before sealing to the ingress key they certify, as the clients do; a refusal whose action "
        + 'is refresh_certificates is answered by reading them again.',
    'x-gb-errors': [],
};

const classes = {
    ...administration, tags: ['identities'], security: [{ session: [] }], 'x-gb-unit': 'classes', 'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
} as const;

/** What each operation on the classes does, and what it answers: the three operations' words. */
const CLASSES_WRITTEN = 'In one transaction under the project\'s erasure mark and its lock of identities: every input of the project read, its classes '
    + 'computed whole by the masker of them and of the judgments of the project\'s last identity step, which an input of an administrator keeps and '
    + 'invalidates none of, the input written, with who said it and when, and the classes published as the next generation, which every request '
    + 'reads from its commit, an identity step asked; an operation refused writes and publishes nothing. A masker that does not answer, 503 '
    + 'masker_unavailable, nothing written. Its answer: that generation, the classes of the identities it named, and the manual links among them '
    + 'that a veto, a class\'s bound of 257 identities or two types keep out of any class. Asked again with its Idempotency-Key and the same request, '
    + 'the same 200 and the answer of the first time, nothing written or published, the caller read again first; another request under the key, '
    + '422 idempotency_key_reused. The answer is kept a day at least, then deleted by the project\'s next operation; an operation refused keeps none. '
    + 'The body\'s generation, where it names one, is the project\'s generation its caller read: another current generation is 409 generation_moved, '
    + 'after the key and before anything else of the request, nothing written.';

/** What a link and a veto do asked again: their words. */
const STANDS = 'Asked again for what stands -- a veto on its pair no unmerge wrote, a link that holds where it stands asked with its type or with none --, it '
    + 'writes nothing, its input kept where it stands in the order of the inputs, and publishes the same classes; any other link is a new input, last in '
    + 'that order, and a veto on a pair an unmerge vetoed is written, the administrator\'s own, which the removal of that unmerge\'s cut leaves.';

/** What each costs. */
const CLASSES_COST = "8 statements, 14 round trips, and 1 call from the core to the masker, which computes the classes: the caller's session read with its "
    + "thumbprint and its administrator's facts; BEGIN, the project's erasure mark held and its lock of identities with the transaction's level, every input of "
    + "the project read with the caller, the outcome its key names and the last generation's state, the call, the input written behind the caller's own lock "
    + "with its audit line, its outcome and the step's ask, the generation published in two, COMMIT. Asked again with its key, 5 and 8 and no call: the outcome "
    + 'read with the inputs, COMMIT';

const CLASSES_REFUSED = [
    'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'idempotency_key_reused', 'admin_session_required', 'identity_not_found',
    'masker_unavailable', 'deadline_exceeded',
] as const;

const classesAnswer = { '200': { description: 'The classes it leaves, at the generation it published.', content: json(IdentityClasses) } } as const;

export const linkIdentities: Operation = {
    ...classes,
    method: 'post',
    path: '/v1/projects/{projectId}/identity-links',
    operationId: 'linkIdentities',
    summary: "Says two identities of the project are one entity: a manual link, which holds against the judge's reading and against their types, never against a veto.",
    description: `${CLASSES_WRITTEN} ${STANDS} A link replaces a veto on its own pair. One that would hold, in one class, a pair a veto keeps apart is 409 link_across_veto; one `
        + 'that would make a class of more than 257 identities, 409 class_too_large; across two types it names the class\'s type, one of the two, and a '
        + 'type of neither, or none, is 409 link_type, as is one named within one type that is not its own.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(IdentityLink) },
    responses: { ...classesAnswer, ...problems('400', '401', '403', '404', '409', '422', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb identities link <identity> <other>',
    'x-gb-round-trips': CLASSES_COST,
    'x-gb-next-step': 'Name the generation it answers in the next input on the classes; a link it lists kept out holds once the veto, the bound or the '
        + 'types that keep it out change.',
    'x-gb-errors': [...CLASSES_REFUSED, 'generation_moved', 'link_across_veto', 'class_too_large', 'link_type'],
    'x-gb-session-use': 'admin',
};

export const vetoIdentities: Operation = {
    ...classes,
    method: 'post',
    path: '/v1/projects/{projectId}/identity-vetoes',
    operationId: 'vetoIdentities',
    summary: 'Says two identities of the project are not one entity: a veto, which no class crosses.',
    description: `${CLASSES_WRITTEN} ${STANDS} A veto replaces a manual link on its own pair; the links that would hold the two in one class stand in none from it, the `
        + 'first in the order of the inputs and each after it that would, and its answer says each.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(IdentityPair) },
    responses: { ...classesAnswer, ...problems('400', '401', '403', '404', '409', '422', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb identities veto <identity> <other>',
    'x-gb-round-trips': CLASSES_COST,
    'x-gb-next-step': 'Name the generation it answers in the next input on the classes; a later link of the pair replaces the veto (linkIdentities).',
    'x-gb-errors': [...CLASSES_REFUSED, 'generation_moved'],
    'x-gb-session-use': 'admin',
};

export const unmergeIdentities: Operation = {
    ...classes,
    method: 'post',
    path: '/v1/projects/{projectId}/identity-unmerges',
    operationId: 'unmergeIdentities',
    summary: 'Takes members of a class out of it: the links between them and the rest of it removed, and a veto between each of them and each of the rest.',
    description: `${CLASSES_WRITTEN} The generation is required: members that are not a part of one class -- an identity in no class, two classes, or `
        + 'the class whole -- are 409 not_one_class at the generation read, and asked again under another key with that generation, the one it '
        + 'published standing since, 409 generation_moved: never parted from the class they stand in by then. Its answer holds every identity of the '
        + 'class it parted, at the generation it published, which names its vetoes.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(IdentityUnmerge) },
    responses: { ...classesAnswer, ...problems('400', '401', '403', '404', '409', '422', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb identities unmerge',
    'x-gb-round-trips': CLASSES_COST,
    'x-gb-next-step': 'Keep the generation it answers, which names the unmerge: removeUnmerge takes its vetoes back.',
    'x-gb-errors': [...CLASSES_REFUSED, 'generation_moved', 'not_one_class'],
    'x-gb-session-use': 'admin',
};

export const removeUnmerge: Operation = {
    ...classes,
    method: 'post',
    path: '/v1/projects/{projectId}/identity-unmerge-removals',
    operationId: 'removeUnmerge',
    summary: "Removes an unmerge's cut: the vetoes it wrote that still stand deleted, an audit line each, and the classes computed again without them.",
    description: `${CLASSES_WRITTEN} The generation is required. The unmerge is named by the generation its answer gave; its vetoes that stand are those `
        + 'no later input on their pair replaced -- a link, or a veto said of the pair --: none standing is 404 unmerge_not_found. The links the unmerge '
        + 'took out stay out: its members stand apart until a link joins them, which no veto of that unmerge refuses any more. Its answer holds the '
        + 'classes of every identity of the vetoes it removed.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(IdentityUnmergeRemoval) },
    responses: { ...classesAnswer, ...problems('400', '401', '403', '404', '409', '422', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb identities remove-unmerge',
    'x-gb-round-trips': CLASSES_COST,
    'x-gb-next-step': 'Join the pairs the unmerge parted with linkIdentities, naming the generation it answers.',
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'idempotency_key_reused', 'admin_session_required',
        'masker_unavailable', 'deadline_exceeded', 'generation_moved', 'unmerge_not_found',
    ],
    'x-gb-session-use': 'admin',
};

export const listIdentities: Operation = {
    ...administration,
    tags: ['identities'],
    security: [{ session: [] }],
    'x-gb-unit': 'classes',
    method: 'post',
    path: '/v1/projects/{projectId}/identity-lists',
    operationId: 'listIdentities',
    summary: "Lists the project's identities for its administrator: each with its type, its class at the current generation and how many documents, "
        + 'passages and writings name it, and, asked in clear, its forms beside its tag and the pairs the judge is unsure of, rendered by the masker for '
        + 'the reply key.',
    description: 'A safe POST without an Idempotency-Key, which writes nothing but the audit line of what it renders, the request proof covering the body '
        + '{ replyKey, consent, pairs } (bh). A page of the identities the project holds, by id from the cursor on (limit, cursor; one no list wrote 400 '
        + 'invalid_request, its issue invalid_cursor, before any statement), each with its type, its class '
        + "at the project's current generation, and how many documents, passages and writings -- the pages it was masked on -- name it: what the core "
        + 'holds, no name among it, encrypted for the reply key (gbcrep/1). Asked in clear, the masker reads the body\'s reply key off the request proof '
        + "that signs it, opens the writings that name each identity, the first by the writings' order up to the page's limit -- every identity's first "
        + "before any second within the bound of what the call to the masker may carry, half of it asked with pairs, an identity past it with fewer forms --, and renders beside its tag "
        + 'a form each holds of it, the forms it writes most first, a slot past its distinct forms not_held, a family the project switches off '
        + 'not_output, a form past its family\'s cap too_long; sealed for that reply key (gbreply/1), which the core relays and cannot open. Asked '
        + "with pairs as well, the rendering holds that many records after the forms: the pairs of a name's identities the judge is unsure of in the "
        + "newest generation's sealed judgments, a score within a step of its calibration's grid of its threshold, past any an administrator linked "
        + "or vetoed, nearest the threshold first, each with the threshold, its score and each side's first form, then records that hold none, of the "
        + 'same length: the page says how many were asked, the rendering alone how many there are; within what the page leaves of that bound the '
        + 'state, the inputs given and each side\'s first writing, a side past it not_held, and no pairs, 0, where the state and the inputs pass it: '
        + 'no record read, of which a reader gives no total, neither unsure nor unsureOf, as where none is asked. '
        + 'A link (linkIdentities) confirms a pair, a veto '
        + '(vetoIdentities) discards it. The core never reads a name in clear: the masker does, and its audit line says the page\'s rows and the '
        + 'writings read. Only an administrator of the project lists it, a member 403 operation_not_permitted; the masker absent, asked in clear, 503.',
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    requestBody: { required: true, content: json(IdentityListRequest) },
    responses: {
        '200': {
            description: "The page, encrypted for the body's reply key (gbcrep/1); asked in clear, the masker's rendering of its forms and of the pairs "
                + 'asked beside it (gbreply/1).',
            headers: noStore(),
            content: json(RenderedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: IdentityList, replyKey: { in: 'body', property: 'replyKey' }, rendered: 'gbreply/1' },
        },
        ...problems('400', '401', '403', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': 'gb identities list',
    'x-gb-round-trips': "2 statements, 4 round trips: the caller's session read with its administrator's facts; the page, each identity's class at "
        + "the current generation and its counts by the passages' tags, and asked in clear, in the same statement, the writings that name them, their "
        + "wraps, the levels again and the audit line, asked with pairs the newest generation's sealed state, its roots, the inputs given and each "
        + "identity's first writing; 1 call of the masker (identity.list), which renders and seals; an ECDH and an AEAD in the core (gbcrep/1). A "
        + 'caller refused, 1 statement and 2 round trips',
    'x-gb-next-step': "Read on by nextCursor; act on what it shows with linkIdentities, vetoIdentities or unmergeIdentities, or propose a person's "
        + 'erasure from an identity (proposeErasure).',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'reply_key_invalid', 'masker_unavailable', 'deadline_exceeded'],
    'x-gb-session-use': 'any',
};

export const edgeListIdentities: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/identity-lists',
    operationId: 'edgeListIdentities',
    tags: ['identities'],
    summary: "The administrator's list of the project's identities at the edge, for who does not seal: the page masked as the core holds it, and "
        + "asked in clear each identity's forms beside its tag and the pairs the judge is unsure of, rendered by the masker in its TLS.",
    description: 'Safe and repeatable. The unbound gbe_ credential alone, a data session\'s REST child, audience edge-rest; no proof and no envelope; '
        + "an MCP host's token is 401 unauthorized here. One call from the masker to the core: the credential and its subject's facts of the "
        + 'project, then the page as listIdentities reads it, by id from the cursor on (limit, cursor; one no list wrote 400 invalid_request, its issue '
        + 'invalid_cursor, before any call), each identity with its type, its class at '
        + "the project's current generation and how many documents, passages and writings name it. Only an administrator of the project lists it: "
        + 'a member 403 operation_not_permitted, another person 403 not_a_member, a project absent or deleted 404 project_not_found. Without '
        + 'consent, or with { mode: masked }, the page as the core '
        + "holds it, no name among it; with { mode: clear }, each family answered by the project's switches, which the core reads again as it reads "
        + "the writings that name the page's identities, within the bound listIdentities says: the masker opens them in its TLS (presentation tls_clear) and beside each identity's tag "
        + 'gives its forms (values), as many as its forms count, those its writings hold most first, a slot past its distinct forms not_held, a family '
        + "switched off not_output; where no family is let out the page stays masked and the presentation says why. Asked with pairs as well, read in "
        + "clear alone: the page says how many were asked where the newest generation keeps its identity step's sealed judgments and they fit what "
        + "the page leaves of the bound, unsure holds that many at most, the pairs of a name's identities the judge is unsure of there, a score within "
        + "a step of its calibration's grid of its threshold, past any an administrator linked or vetoed, nearest the threshold first, each with the "
        + "threshold, its score and beside each side's tag its first form or why it stays a tag, and unsureOf says how many there are in all; the page "
        + "says 0 where none keeps them or they pass it, and then holds neither unsure nor unsureOf: pairs not read are no total of none. A link "
        + "(linkIdentities) of the two confirms a pair, a veto (vetoIdentities) discards it. Each request released to be rendered in clear is in "
        + "the project's audit. A bound credential is 401 bound_credential_requires_request_proof before the body is read; a body of "
        + "application/jose, a sealed client's, 415 unsupported_media_type before it is read.",
    security: [{ edgeToken: [] }],
    parameters: [param('ProjectId'), param('Limit'), param('Cursor')],
    requestBody: { required: true, content: json(EdgeIdentityListRequest) },
    responses: {
        '200': {
            description: "The page, masked as the core holds it, and asked in clear each identity's forms beside its tag and the pairs asked beside it.",
            content: json(EdgeIdentityList),
        },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...edgeProblem(),
    },
    'x-gb-plane': 'edge',
    'x-gb-unit': 'classes',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'unbound',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 call from the masker to the core, 2 statements and 4 round trips, no lock: the credential with its subject's facts of the "
        + "project; the page, each identity's class at the current generation and its counts by the passages' tags, and asked in clear in the same "
        + 'statement the writings that name them, their wraps, the levels again and the audit line, its one write, and asked with pairs the newest '
        + "generation's sealed state, its roots, the inputs given and each name identity's first writing",
    'x-gb-next-step': "Read on by nextCursor; link, veto or unmerge what it shows with the administrator's session on the core (linkIdentities, "
        + 'vetoIdentities, unmergeIdentities).',
    'x-gb-errors': [
        'invalid_request', 'bound_credential_requires_request_proof', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'rate_limited',
        'unavailable',
    ],
};

const erasures = { ...administration, tags: ['erasures'], security: [{ session: [] }], 'x-gb-unit': 'erasure' } as const;

export const proposeErasure: Operation = {
    ...erasures,
    method: 'post',
    path: '/v1/projects/{projectId}/erasure-proposals',
    operationId: 'proposeErasure',
    summary: "Proposes a person's erasure: given one of her identities, what is hers at the project's current generation, each with the masked passage it stands in.",
    description: 'A safe POST without an Idempotency-Key, which writes nothing, the request proof covering the body { identity, replyKey } (bh). '
        + "Her class's identities that an administrator's links reach from her, each writing inside a page's URL that stands for one of them, each "
        + 'identifier, domain, e-mail and phone a write holds beside her, and each identity the identity step read beside her class and did not link, '
        + 'which the masker tells: candidates, which no erasure takes unconfirmed; the masker absent, 503. The 200 is the encrypted reply '
        + 'of gbcrep/1 for the reply key, its plaintext ErasureProposal: whoever repeats a captured request receives a proposal it cannot open. An '
        + 'identity the project does not hold is 404 identity_not_found.',
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: { required: true, content: json(ErasureProposalRequest) },
    responses: {
        '200': {
            description: "The proposal, encrypted for the body's reply key (gbcrep/1).",
            headers: noStore(),
            content: json(EncryptedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: ErasureProposal, replyKey: { in: 'body', property: 'replyKey' } },
        },
        ...problems('400', '401', '403', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': 'gb erasures propose <identity>',
    'x-gb-round-trips': "2 statements, 4 round trips: the caller's session read with its administrator's facts, the project's current generation, the "
        + "candidates at it and the step's sealed state; the masked passage of each; a call of the masker where a state is kept, the identities the step "
        + 'read beside her class and did not link, and a statement more, their types, where it names one; an ECDH and an AEAD in the core (gbcrep/1)',
    'x-gb-next-step': "Confirm the ids to erase, at the generation it names, with confirmErasure under the administrator's session.",
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'reply_key_invalid', 'identity_not_found', 'masker_unavailable', 'deadline_exceeded'],
    'x-gb-session-use': 'any',
};

export const confirmErasure: Operation = {
    ...erasures,
    method: 'post',
    path: '/v1/projects/{projectId}/erasures',
    operationId: 'confirmErasure',
    summary: "Confirms a person's erasure: exact ids at the generation that showed them, her account, or both, written as the erasure's record, which its runner takes from its commit.",
    description: "The administrator's session and its request proof. BY HER IDENTITIES: each id is one the proposal of the identity holds at the generation named, a "
        + 'generation the project keeps (0 only while none is published), and at the current one: another id is 409 not_proposed, a generation it keeps no more 409 generation_not_kept, an identity it does not '
        + 'hold 404 identity_not_found, and nothing is written. The erasure acts on the ids confirmed alone, whatever generation is published since; '
        + 'its audit line names its record, never her. Asked again with the same Idempotency-Key and the same body, the same 202 and the erasure of '
        + 'the first time; another body under the key, 422 idempotency_key_reused, and any body once the erasure ended, its record keeping no digest of her ids. '
        + 'The confirmation reads the classes at its statement\'s start, a veto said while it runs not read, and takes the exact ids it was given. The '
        + 'erasure takes what the archives hold when it runs, and a document sent again that names her makes her again; it reads every text of the project '
        + 'for a name of hers that no masking read, which goes too; a part of her name alone, another spelling, and, where no key of hers says a text holds '
        + 'her, a form in small letters or a first name that is an everyday word stay; a form of hers in clear that '
        + 'stands alone is hers, inside another\'s whole name in clear it is not; a link held back only by a veto of hers is live once she is erased. BY HER '
        + 'ACCOUNT, the subject of who owns, administers or is a member of the project or was, or wrote in it, 404 account_not_found otherwise: what she wrote by her sessions and '
        + 'her MCP hosts goes, whoever administers -- her documents, each as its deletion takes it, her pages in flight, her conversations with their threads '
        + 'and the turns she sent in another\'s with their answers --; what others wrote that names her stays, her identities\' to take; a type her documents '
        + 'created that another\'s record names stays for its contract, without her id and with none of the text they gave it, her room for new ones whole '
        + 'again; her requests stay, who asked gone. Her rights in the project are untouched, and what she writes once the erasure ended is new; where no project gives her a right as '
        + 'it starts, or, where one did, as it ends, the sessions she has by then end with it.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(ErasureConfirmationRequest) },
    responses: {
        '202': {
            description: 'Confirmed, or the same operation asked again.',
            headers: { Location: { description: "The erasure's state: /v1/projects/{projectId}/erasures/{erasureId}.", schema: z.string() } },
            content: json(ErasureAccepted),
        },
        ...problems('400', '401', '403', '404', '409', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb erasures confirm <identity>',
    'x-gb-round-trips': '1 statement, 2 round trips: the caller read again behind their lock, the generation kept, the proposal at it, the account found, the record and its '
        + 'audit line; a statement more, the operation read again, where another of it was met in flight; where an id is in no proposal but its '
        + 'statement read a state, a call of the masker, the identities the step read beside her class and did not link, and the statement again with them',
    'x-gb-next-step': 'Follow the erasure by the erasureId its 202 names (getErasure) until it ends, then read the destinations a release showed her '
        + 'names (getErasureRecipients).',
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ADMINISTERED, 'idempotency_key_reused', 'admin_session_required',
        'identity_not_found', 'generation_not_kept', 'not_proposed', 'account_not_found', 'masker_unavailable', 'deadline_exceeded',
    ],
    'x-gb-session-use': 'admin',
};

/** A list of an erasure's states as a query's one text writes it, comma separated, each a state's name. */
const STATE = `(?:${ERASURE_STATES.join('|')})`;
const ERASURE_STATES_LIST = new RegExp(`^${STATE}(?:,${STATE}){0,${ERASURE_STATES.length - 1}}$`);

export const listErasures: Operation = {
    ...erasures,
    method: 'get',
    path: '/v1/projects/{projectId}/erasures',
    operationId: 'listErasures',
    summary: "The erasures the project's administrators confirmed, the first confirmed first, each by its id, its state and its instants, never by whom it is of: "
        + 'those in the states asked, or all.',
    description: 'Whoever administers the project, with either session; a page at a time, its cursor the last erasure of the page before, whatever its state '
        + 'since. Those not finished are the confirmed and the erasing.',
    parameters: [param('ProjectId'), param('RequestProof'), {
        name: 'state',
        in: 'query',
        required: false,
        description: 'The states listed, comma separated: confirmed, erasing, erased; all unless given. confirmed,erasing lists those not finished.',
        schema: z.string().regex(ERASURE_STATES_LIST),
    }, param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page of the erasures.', content: json(ErasurePage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb erasures list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Read one that is not erased by its id (getErasure): its steps say how far it is, and its lastFailure what it waits for.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const getErasure: Operation = {
    ...erasures,
    method: 'get',
    path: '/v1/projects/{projectId}/erasures/{erasureId}',
    operationId: 'getErasure',
    summary: "A person's erasure as its record says it: its state and steps, its attempts and last failure, and once ended what it came to.",
    description: 'Ended, it took what the archives held: her passages and records whose vectors it cleared are found by their words and not by their '
        + 'meaning, the erasure waiting for no provider to compute them again.',
    parameters: [param('ProjectId'), param('ErasureId'), param('RequestProof')],
    responses: { '200': { description: 'The erasure.', content: json(ErasureState) }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb erasures get <erasureId>',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Ask again until its state is erased, its lastFailure saying what it waits for; then read the destinations a release showed her '
        + 'names (getErasureRecipients).',
    'x-gb-errors': [...ADMINISTERED, 'erasure_not_found'],
    'x-gb-session-use': 'any',
};

export const getErasureRecipients: Operation = {
    ...erasures,
    method: 'get',
    path: '/v1/projects/{projectId}/erasures/{erasureId}/recipients',
    operationId: 'getErasureRecipients',
    summary: "The destinations a release showed an erased person's names to, by day: the recipients whoever erases her decides whether to tell (GDPR art. 19).",
    description: "Read by the erasure's step of her identities before it writes her tags [REDACTED] in the lines of the releases that showed them, which then say "
        + 'no more which destinations were shown her names; kept on the record past its end, naming no one. The product tells no destination: '
        + 'whether to tell them, and what to answer her, is the controller\'s. Null until that step, and for an erasure by her account alone.',
    parameters: [param('ProjectId'), param('ErasureId'), param('RequestProof')],
    responses: { '200': { description: 'Its recipients.', content: json(ErasureRecipients) }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb erasures recipients <erasureId>',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Decide whether to tell each destination, and what to answer her; while the list is null, ask again once the erasure's "
        + "identities' step is done (getErasure).",
    'x-gb-errors': [...ADMINISTERED, 'erasure_not_found'],
    'x-gb-session-use': 'any',
};

const deletions = { ...administration, security: [{ session: [] }], 'x-gb-unit': 'deletions', 'x-gb-idempotency': 'none' } as const;

/** What every deletion leaves to the worker, in its words: the upkeep of what the deletion touched, which no request waits for. */
const UPKEEP = 'Once committed, and once no snapshot of the database older than the deletion is left, the worker rebuilds the indexes of the words '
    + 'of each Space it touched and vacuums and analyzes every table it took rows from, so that no index entry and no statistic keeps what it took; '
    + 'the request waits for none of it.';

/** What every deletion leaves of itself, and whom it tells. */
const AUDITED = 'Its audit line says who deleted what kind of thing and when, nothing of what it took, kept a year whatever becomes of the '
    + 'project; once it committed, the masker is told, so that its sessions of the workspace drop what they held, the answer waiting for that '
    + 'tell within its deadline, never for its outcome.';

export const deleteDocument: Operation = {
    ...deletions,
    method: 'delete',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/documents/{documentId}',
    operationId: 'deleteDocument',
    tags: ['documents'],
    summary: 'Deletes a document of a Space with every row of it, in one transaction: gone for every reader at its commit.',
    description: "Whoever administers the project -- its owner, or the holder of a live grant --, with the administrator's session and its request "
        + "proof. The Space's deletion counter moved first, in the statement that reads the caller, only where she administers the project and "
        + 'the Space holds the document, so that a turn of the Space in flight writes nothing from it and answers 503; then the document\'s row '
        + "locked with the documents whose replacement names it, as a stage takes them; its pages held for a version ended, their content with "
        + "them; its passages, tables, records and their words and vectors taken by the keys; the writes no row names any more retired with their "
        + 'dictionaries; the '
        + 'automatic types it alone created, or whose records alone named them, withdrawn with their vocabulary where no record names them any '
        + 'more; what names it as the memory a write replaces cleared, on the replacing document and its jobs; every answer derived from it '
        + 'retired, in any thread and any Space; an identity step asked, which computes the classes again without it, and the identities its rows '
        + 'named added to the day\'s batch; last, its source fenced: a write the reception admitted before the deletion, or a page of a version '
        + 'it or an earlier deletion of the source found short of its last page, is refused 409 document_deleted, '
        + 'after a new upload of the document too, and the document is sent anew as a new upload, whose later pages and versions are '
        + 'received. ' + AUDITED + ' ' + UPKEEP + ' A document of a Space marked deleted, which the worker deletes with its Space, is deleted so '
        + 'meanwhile; a document the Space does not hold, or one deleted already, is 404 document_not_found, no counter moved. A memory\'s '
        + 'deletion, once committed, takes what a write bound to it meanwhile off the replacing document and its jobs, but where that write '
        + 'commits after it, or the deletion ends before it; asked again, such a write answers unbound.',
    parameters: [param('ProjectId'), param('SpaceId'), param('DocumentId'), param('RequestProof')],
    responses: { '204': { description: 'Deleted.' }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb documents delete',
    'x-gb-round-trips': "12 statements, 22 round trips, a memory's 13 and 24; one statement and two round trips more where it may leave an "
        + 'automatic type with no user, and one and two more where a write replaces it: BEGIN, the Space\'s counter moved with the caller read, '
        + 'the document locked with those bound to it and its audit line, the namespaces its passages name read, those its records name read '
        + 'with the automatic types it may leave with no user locked, its held pages ended, what names it replaced cleared where something does, '
        + 'its row deleted, those types withdrawn where no record names them, the namespaces no row names any more locked and retired, the walk '
        + "of the answers derived from it, its source's fence with its project's row, its identity step asked, the day's batch and the upkeep of "
        + "its Space and of every table it touched asked, COMMIT; a memory's settling after it. One refused, or of another Space, 3 and 4",
    'x-gb-next-step': 'To have the document again, send it anew, as a new upload (ingestMemory).',
    'x-gb-errors': [...ADMINISTERED, 'document_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const deleteSpace: Operation = {
    ...deletions,
    method: 'delete',
    path: '/v1/projects/{projectId}/spaces/{spaceId}',
    operationId: 'deleteSpace',
    tags: ['projects'],
    summary: 'Deletes a Space: gone for every reader at its commit, its rows taken after by the worker; the keys that write in it revoked in the same transaction.',
    description: "Whoever administers the project, with the administrator's session and its request proof. The Space's row is marked deleted, after "
        + 'every write that holds it has committed, so that no write lands in it after; then every key whose spaces name it is revoked with its '
        + 'lineage, a key that only reads it keeping its other Spaces and reading it as no Space. A key issued while it runs waits for it and is '
        + 'refused, 404 space_not_found; a rotation or an adoption of a key whose spaces name the Space waits for it too, and is refused, 404 '
        + 'key_not_found, its key revoked. Two minutes after the mark, once no reader that found the Space live can still be '
        + 'reading it, the worker deletes its rows in steps, each a transaction of its own -- a document a step, with the automatic types it '
        + 'leaves with no user, then its other rows a table at a time --, and last its row and its partitions, a step that fails put off on '
        + 'the Space\'s row for its pause. ' + AUDITED + ' ' + UPKEEP + ' A Space the project does not hold, or one deleted already, is 404 '
        + 'space_not_found.',
    parameters: [param('ProjectId'), param('SpaceId'), param('RequestProof')],
    responses: { '204': { description: 'Deleted.' }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb spaces delete',
    'x-gb-round-trips': "4 statements, 6 round trips: BEGIN, the caller read with the Space marked deleted and its audit line, the keys whose "
        + 'spaces name it revoked with their audit lines and the worker told, COMMIT',
    'x-gb-next-step': 'Issue the keys its agents still need on live Spaces (createKey); a call that names it is 404 space_not_found from its commit.',
    'x-gb-errors': [...ADMINISTERED, 'space_not_found', 'admin_session_required'],
    'x-gb-session-use': 'admin',
};

export const deleteProject: Operation = {
    ...deletions,
    method: 'delete',
    path: '/v1/projects/{projectId}',
    operationId: 'deleteProject',
    tags: ['projects'],
    summary: 'Deletes a project: gone for every reader at its commit, its rows taken after by the worker; its owner alone.',
    description: "The project's owner, with the administrator's session and its request proof; whoever else administers it is 403 "
        + "operation_not_permitted. The project's row is marked deleted under its lock, after every write that holds it has committed -- a change "
        + 'of its policy or its settings among them --, so that none commits after: every key and every session reads it as no project from the '
        + 'commit. Two minutes after the mark, once no reader that found it live can still be reading it, the worker deletes its Spaces as it '
        + 'deletes a Space, then its own rows a table at a time, and last its row, its creation\'s key kept so that the creation asked again '
        + 'answers 422. ' + AUDITED + ' ' + UPKEEP + ' A project deleted already is 404 project_not_found.',
    parameters: [param('ProjectId'), param('RequestProof')],
    responses: { '204': { description: 'Deleted.' }, ...problems('401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb projects delete',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Another project is created anew under a new Idempotency-Key (createProject): the deleted one's key answers 422.",
    'x-gb-errors': [...ADMINISTERED, 'admin_session_required'],
    'x-gb-session-use': 'admin',
};
