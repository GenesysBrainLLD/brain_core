// The gate's closed tables: the roles an operation plays, bound to its operationId, and each operationId bound to its
// plane, method and path, so that an invariant does not hang on a flag or a name the same change can move. A new
// operation is red until a line here declares its role: no role is inherited from a name, or by default.

import { OPENED_TOOL_NAMES, toolOperationId } from '../../packages/masker-wire/src/tools.ts';

export const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head', 'trace'] as const;

/**
 * The agent's tools opened to outside agents, one role for all, declared here as a class: each a safe POST of the data plane,
 * sealed on the core, its reply content encrypted for the envelope's key, at /tools/<its name in kebab case>. A tool the table drops
 * leaves every list with it.
 */
const OPENED_TOOL_OPS: readonly string[] = OPENED_TOOL_NAMES.map(toolOperationId);

/** The security schemes each plane admits. */
export const PLANE_SCHEMES: Readonly<Record<string, ReadonlySet<string>>> = {
    core: new Set(['session', 'apiKey']),
    edge: new Set(['edgeToken']),
    internal: new Set(['session', 'maskerService']),
};
export const BOUND_SCHEMES = new Set(['session', 'apiKey']);
export const PLANES = new Set(['core', 'edge', 'internal']);
export const STABILITY = new Set(['internal', 'preview', 'stable', 'planned']);
export const CREDENTIAL = new Set(['none', 'bound', 'bound-session', 'unbound', 'session', 'service']);
export const IDEMPOTENCY = new Set(['required', 'none']);
export const PROOF = new Set(['request', 'envelope', 'body-c9', 'none']);
export const WINDOW_BASIS = new Set(['job_finished', 'row_lifetime']);
export const OP_EXTENSIONS = new Set(['x-gb-plane', 'x-gb-unit', 'x-gb-stability', 'x-gb-credential', 'x-gb-sealed', 'x-gb-sealed-payload',
    'x-gb-proof', 'x-gb-idempotency', 'x-gb-idempotency-window', 'x-gb-safe', 'x-gb-repeatable', 'x-gb-masked-input', 'x-gb-fields',
    'x-gb-fields-always', 'x-gb-fields-asked', 'x-gb-fields-of', 'x-gb-never-fields', 'x-gb-cli', 'x-gb-cli-output', 'x-gb-mcp', 'x-gb-round-trips',
    'x-gb-next-step', 'x-gb-errors', 'x-gb-session-use', 'x-gb-since', 'x-gb-body-most']);
export const NEVER_FIELDS_OF_A_JOB = new Set(['body', 'request', 'content', 'payload']);
/**
 * The job status's fields, closed, as ROLE_TABLE holds the routes: what the job's route answers and selects from. Held to
 * its x-gb-fields alone, both the declaration's, the status's properties would pass a synonym of the job's body declared in both.
 */
export const JOB_FIELDS = new Set(['jobId', 'kind', 'state', 'attempts', 'enqueuedAt', 'finishedAt', 'outcome', 'documentId', 'version', 'laterStages']);
/** Those the job status answers only where they are asked for, closed too: a field that a client of the first release does not know, in an answer it did not ask it of, is refused with the whole answer. */
export const JOB_FIELDS_ASKED = new Set(['laterStages']);
/** A later stage's members in the job status, closed as the job's own fields are: which it is, and its state, its end and its outcome by the names the job says its own by. */
export const LATER_STAGE_FIELDS = new Set(['stage', 'state', 'finishedAt', 'outcome']);

/** The proofs, by the names the gate reads them under: the request proof and the sealed envelope's. */
export const PROOF_HEADERS = ['GB-Request-Proof', 'GB-Envelope-Proof'] as const;
/**
 * Every request header the gate reads, by the name it reads it under: the proofs, the end user and the idempotency key.
 * An HTTP field's name has no case (RFC 9110, 5.1), and the gate finds a header by its name: a parameter named one of
 * these under another case is the same header, which the gate would not see.
 */
export const READ_HEADERS: readonly string[] = [...PROOF_HEADERS, 'GB-End-User', 'Idempotency-Key'];

const SECRET_NAMES = ['bearer', 'token', 'apiKey', 'access_token', 'refresh_token', 'secret', 'password', 'privateKey', 'clientSecret', 'client_secret'];
const normal = (name: string): string => name.toLowerCase().replaceAll('_', '').replaceAll('-', '');
const SECRET_NAMES_NORMAL = new Set(SECRET_NAMES.map(normal));

/** A name of a secret, compared without case, underscores and dashes: apiKey, api_key and Api-Key are one name. */
export function isSecretName(name: unknown): boolean {
    return typeof name === 'string' && SECRET_NAMES_NORMAL.has(normal(name));
}

export const STORE_KINDS = new Set(['keychain', 'file-0600']);
export const FILE_FLAG = '--out <path>';
export const ROTATION = 'post /v1/sessions/current/rotations';
export const EDGE_TOKENS = 'post /v1/edge-tokens';
export const ADOPTION = 'post /v1/projects/{projectId}/keys/{keyId}/adoptions';

/** The writers of a delegation, and the killers of what one subject holds of it, each with what it costs, its caller read first. */
export const DELEGATION_COST: Readonly<Record<string, string>> = {
    'post /v1/projects/{projectId}/keys': '5 statements, 8 round trips',
    [ADOPTION]: '5 statements, 8 round trips',
    'post /v1/projects/{projectId}/key-revocations': '5 statements, 8 round trips',
    'post /v1/projects/{projectId}/administrator-removals': '5 statements, 8 round trips',
};

export const NO_CREDENTIAL_OPS = new Set(['getSurface', 'getEdgeSurface', 'createSession', 'getMaskerCertificates',
    'getAuthorizationServerMetadata', 'oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken', 'getProtectedResourceMetadata']);
export const DATA_PLANE_OPS = new Set(['ingestMemory', 'search', 'getJob', 'listSpaces', 'readChanges', 'listTypes', 'getCurrentCredential', 'createConversation', 'sendMessage',
    'readMaskedHistory', 'readHistory', 'deleteConversation', 'deleteMessage', 'forgetFacts', 'createEndUser', 'deleteEndUser', 'askErasure', 'askVeto', 'getPersonRequest', ...OPENED_TOOL_OPS]);
export const CONTENT_OPS = new Set(['ingestMemory', 'search', 'sendMessage', 'readHistory', ...OPENED_TOOL_OPS]);
export const MASKED_INPUT_OPS = new Set(['internalIngestMasked', 'internalEdgeSearch']);
export const SAFE_OPS = new Set(['search', 'readHistory', 'readMaskedHistory', 'readChanges', 'edgeSearch', 'internalEdgeGetJob', 'internalEdgeCredential', 'internalEdgeListSpaces',
    'internalEdgeAdmitSearch', 'internalEdgeSearch', 'proposeErasure', 'listIdentities', 'edgeListIdentities', 'internalEdgeListIdentities', ...OPENED_TOOL_OPS]);
/**
 * The writes declared repeatable (x-gb-repeatable), closed: the clients send each again with no Idempotency-Key, on a retryable answer or on
 * none, so one whose repetition writes a second effect -- a subject's keys revoked again, the keys issued since among them -- would write it
 * unasked. A key's revocation asked again ends what is left of its lineage; an app's removal and the logout write nothing: the same 204.
 */
export const REPEATABLE_WRITES = new Set(['deleteApp', 'deleteCurrentSession', 'revokeKey']);
export const IDEMPOTENCY_EXEMPT = new Set(['createSession', 'createEdgeToken', 'rotateClientKey', 'oauthToken', 'oauthConsent', 'revokeKeysHeldBy',
    'internalEdgeAdmit', 'internalIngestMasked', 'addAdministrator', 'removeAdministrator', 'addMember', 'removeMember', 'askErasure', 'askVeto',
    'closePersonRequest', 'forgetFacts', 'declareType', 'closeType']);
export const SECRET_OPS = new Set(['createSession', 'createEdgeToken', 'createKey', 'adoptKey', 'oauthToken']);
export const ADMIN_WRITES = new Set(['createKey', 'revokeKey', 'createApp', 'updateApp', 'deleteApp', 'putPolicy', 'adoptKey', 'revokeKeysHeldBy',
    'createProject', 'createSpace', 'updateProject', 'addAdministrator', 'removeAdministrator', 'addMember', 'removeMember', 'linkIdentities', 'vetoIdentities',
    'unmergeIdentities', 'removeUnmerge', 'confirmErasure', 'closePersonRequest', 'deleteDocument', 'deleteSpace', 'deleteProject', 'createClosingGrant',
    'deleteClosingGrant', 'declareType', 'closeType']);
export const SESSION_USE = new Set(['data', 'admin', 'any']);
export const ANY_SESSION_OPS = new Set(['deleteCurrentSession', 'rotateClientKey', 'getCurrentCredential', 'listProjects', 'listKeys', 'getKey',
    'listApps', 'getApp', 'getPolicy', 'listAdministrators', 'listMembers', 'proposeErasure', 'listErasures', 'getErasure', 'getErasureRecipients', 'askErasure', 'askVeto', 'getPersonRequest',
    'listPersonRequests', 'listIdentities', 'listClosingGrants']);
export const DATA_SESSION_OPS = new Set(['createEdgeToken', 'getJob', 'listSpaces', 'readChanges', 'listTypes', 'ingestMemory', 'search', 'createConversation', 'sendMessage',
    'readMaskedHistory', 'readHistory', 'deleteConversation', 'deleteMessage', 'forgetFacts', 'internalIngestMasked', ...OPENED_TOOL_OPS]);
export const SESSION_USE_OF: Readonly<Record<string, string>> = {
    ...Object.fromEntries([...ADMIN_WRITES].map((o) => [o, 'admin'])),
    ...Object.fromEntries([...ANY_SESSION_OPS].map((o) => [o, 'any'])),
    ...Object.fromEntries([...DATA_SESSION_OPS].map((o) => [o, 'data'])),
};
/** Every POST in exactly one of three lists: a creation, with its Idempotency-Key; a safe POST; a declared exception. */
export const IDEMPOTENT_CREATIONS = new Set(['ingestMemory', 'edgeIngestMemory', 'createKey', 'createApp', 'adoptKey',
    'createConversation', 'sendMessage', 'createProject', 'createSpace', 'confirmErasure', 'linkIdentities', 'vetoIdentities', 'unmergeIdentities', 'removeUnmerge',
    'createEndUser', 'createClosingGrant']);
export const LOCAL_COMMANDS = new Set(['gb init', 'gb profile add', 'gb mcp serve', 'gb --admin', 'gb shell']);
export const ADMIN_LOCAL = { command: 'gb --admin', calls: 'createSession', use: 'admin', store: { kinds: ['keychain', 'memory'], default: 'keychain' } } as const;

/** Each operationId bound to its plane, method and path, closed. */
export const ROLE_TABLE: Readonly<Record<string, readonly [string, string, string]>> = {
    addAdministrator: ['core', 'post', '/v1/projects/{projectId}/administrators'],
    createEndUser: ['core', 'post', '/v1/projects/{projectId}/end-users'],
    deleteEndUser: ['core', 'delete', '/v1/projects/{projectId}/end-users/{endUserId}'],
    askErasure: ['core', 'post', '/v1/projects/{projectId}/erasure-requests'],
    askVeto: ['core', 'post', '/v1/projects/{projectId}/veto-requests'],
    getPersonRequest: ['core', 'get', '/v1/projects/{projectId}/person-requests/{requestId}'],
    listPersonRequests: ['core', 'get', '/v1/projects/{projectId}/person-requests'],
    closePersonRequest: ['core', 'post', '/v1/projects/{projectId}/person-request-closures'],
    addMember: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/members'],
    deleteDocument: ['core', 'delete', '/v1/projects/{projectId}/spaces/{spaceId}/documents/{documentId}'],
    deleteSpace: ['core', 'delete', '/v1/projects/{projectId}/spaces/{spaceId}'],
    deleteProject: ['core', 'delete', '/v1/projects/{projectId}'],
    linkIdentities: ['core', 'post', '/v1/projects/{projectId}/identity-links'],
    vetoIdentities: ['core', 'post', '/v1/projects/{projectId}/identity-vetoes'],
    unmergeIdentities: ['core', 'post', '/v1/projects/{projectId}/identity-unmerges'],
    removeUnmerge: ['core', 'post', '/v1/projects/{projectId}/identity-unmerge-removals'],
    listIdentities: ['core', 'post', '/v1/projects/{projectId}/identity-lists'],
    proposeErasure: ['core', 'post', '/v1/projects/{projectId}/erasure-proposals'],
    confirmErasure: ['core', 'post', '/v1/projects/{projectId}/erasures'],
    listErasures: ['core', 'get', '/v1/projects/{projectId}/erasures'],
    getErasure: ['core', 'get', '/v1/projects/{projectId}/erasures/{erasureId}'],
    getErasureRecipients: ['core', 'get', '/v1/projects/{projectId}/erasures/{erasureId}/recipients'],
    adoptKey: ['core', 'post', '/v1/projects/{projectId}/keys/{keyId}/adoptions'],
    createApp: ['core', 'post', '/v1/projects/{projectId}/apps'],
    createClosingGrant: ['core', 'post', '/v1/projects/{projectId}/closing-grants'],
    listClosingGrants: ['core', 'get', '/v1/projects/{projectId}/closing-grants'],
    deleteClosingGrant: ['core', 'delete', '/v1/projects/{projectId}/closing-grants/{grantId}'],
    listTypes: ['core', 'get', '/v1/projects/{projectId}/types'],
    declareType: ['core', 'post', '/v1/projects/{projectId}/types'],
    closeType: ['core', 'post', '/v1/projects/{projectId}/types/{typeId}/state'],
    createConversation: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/conversations'],
    createEdgeToken: ['core', 'post', '/v1/edge-tokens'],
    createKey: ['core', 'post', '/v1/projects/{projectId}/keys'],
    createProject: ['core', 'post', '/v1/projects'],
    createSession: ['core', 'post', '/v1/sessions'],
    createSpace: ['core', 'post', '/v1/projects/{projectId}/spaces'],
    deleteApp: ['core', 'delete', '/v1/projects/{projectId}/apps/{appId}'],
    deleteCurrentSession: ['core', 'delete', '/v1/sessions/current'],
    edgeGetJob: ['edge', 'get', '/v1/projects/{projectId}/jobs/{jobId}'],
    edgeIngestMemory: ['edge', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/memories'],
    edgeListSpaces: ['edge', 'get', '/v1/projects/{projectId}/spaces'],
    edgeListIdentities: ['edge', 'post', '/v1/projects/{projectId}/identity-lists'],
    edgeSearch: ['edge', 'post', '/v1/projects/{projectId}/search'],
    getApp: ['core', 'get', '/v1/projects/{projectId}/apps/{appId}'],
    getAuthorizationServerMetadata: ['core', 'get', '/.well-known/oauth-authorization-server'],
    getCurrentCredential: ['core', 'get', '/v1/credentials/current'],
    getEdgeSurface: ['edge', 'get', '/v1/openapi.json'],
    getJob: ['core', 'get', '/v1/projects/{projectId}/jobs/{jobId}'],
    getKey: ['core', 'get', '/v1/projects/{projectId}/keys/{keyId}'],
    getMaskerCertificates: ['core', 'get', '/v1/masker/certificates'],
    getPolicy: ['core', 'get', '/v1/projects/{projectId}/policy'],
    getProtectedResourceMetadata: ['edge', 'get', '/.well-known/oauth-protected-resource/mcp'],
    getSurface: ['core', 'get', '/v1/openapi.json'],
    ingestMemory: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/memories'],
    // The edge's channel to the core: the admissions, whose tickets the masked ingest and the search take, the job's read, the credential's.
    internalEdgeAdmit: ['internal', 'post', '/v1/edge/admission'],
    internalEdgeAdmitSearch: ['internal', 'post', '/v1/edge/search-admission'],
    internalEdgeGetJob: ['internal', 'post', '/v1/edge/job'],
    internalEdgeCredential: ['internal', 'post', '/v1/edge/credential'],
    internalEdgeListSpaces: ['internal', 'post', '/v1/edge/spaces'],
    internalEdgeListIdentities: ['internal', 'post', '/v1/edge/identity-list'],
    internalEdgeSearch: ['internal', 'post', '/v1/edge/search'],
    internalIngestMasked: ['internal', 'post', '/v1/ingest'],
    listAdministrators: ['core', 'get', '/v1/projects/{projectId}/administrators'],
    listApps: ['core', 'get', '/v1/projects/{projectId}/apps'],
    listKeys: ['core', 'get', '/v1/projects/{projectId}/keys'],
    listMembers: ['core', 'get', '/v1/projects/{projectId}/spaces/{spaceId}/members'],
    listProjects: ['core', 'get', '/v1/projects'],
    listSpaces: ['core', 'get', '/v1/projects/{projectId}/spaces'],
    oauthAuthorize: ['core', 'get', '/oauth/authorize'],
    // The identity provider's return, which answers the consent page, and the page's approval: the person's part of the authorization.
    oauthCallback: ['core', 'get', '/oauth/callback'],
    oauthConsent: ['core', 'post', '/oauth/consent'],
    oauthToken: ['core', 'post', '/oauth/token'],
    putPolicy: ['core', 'put', '/v1/projects/{projectId}/policy'],
    readHistory: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history'],
    // The masked history: a safe POST with the reply key in its body, never a GET of the messages, whose masked page
    // would travel in clear to whoever repeated a captured request.
    readMaskedHistory: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked'],
    readChanges: ['core', 'post', '/v1/projects/{projectId}/changes'],
    deleteConversation: ['core', 'delete', '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}'],
    deleteMessage: ['core', 'delete', '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}'],
    forgetFacts: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget'],
    removeAdministrator: ['core', 'post', '/v1/projects/{projectId}/administrator-removals'],
    removeMember: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/member-removals'],
    revokeKey: ['core', 'delete', '/v1/projects/{projectId}/keys/{keyId}'],
    revokeKeysHeldBy: ['core', 'post', '/v1/projects/{projectId}/key-revocations'],
    rotateClientKey: ['core', 'post', '/v1/sessions/current/rotations'],
    search: ['core', 'post', '/v1/projects/{projectId}/search'],
    sendMessage: ['core', 'post', '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages'],
    updateApp: ['core', 'patch', '/v1/projects/{projectId}/apps/{appId}'],
    updateProject: ['core', 'patch', '/v1/projects/{projectId}'],
    ...Object.fromEntries(OPENED_TOOL_NAMES.map((name) => [toolOperationId(name), ['core', 'post', `/v1/projects/{projectId}/tools/${name.replaceAll('_', '-')}`] as const])),
};

/** The metadata of a key, which its deliveries answer beside its secret. */
const KEY_METADATA = ['keyId', 'appId', 'name', 'spaces', 'readSpaces', 'operations', 'clear', 'readClear', 'clientKeyThumbprint', 'createdAt', 'expiresAt',
    'revokedAt', 'replaces', 'lineageId', 'heldBy', 'replaceKind'];

export const REPLY_PROFILE = 'gbcrep/1';
/** The masker's rendering beside a reply asked in clear (docs/architecture/formats/client.md, gbreply/1): the one a response's x-gb-reply may declare. */
export const RENDERED_PROFILE = 'gbreply/1';

export type ResponseRole = {
    readonly role: string;
    readonly reply: { readonly profile: string; readonly replyKey: { readonly in: string; readonly property: string } } | null;
    readonly top: ReadonlySet<string>;
    readonly secrets: ReadonlySet<string>;
    readonly consts: Readonly<Record<string, string>>;
    readonly replaced?: ReadonlySet<string>;
};

/**
 * Each delivery bound to its route -- the operationId and the status -- and to a structural signature of its resolved schema
 * (ResponseRole), never to a schema's name, so that a rename or a swap of schemas moves no role and no other route answers one.
 */
export const RESPONSE_ROLES: ReadonlyArray<readonly [string, string, ResponseRole]> = [
    ['createEdgeToken', '201', {
        role: 'the delivery of an edge token (gbe_, audience edge-rest), encrypted for the reply key of the body',
        reply: { profile: REPLY_PROFILE, replyKey: { in: 'body', property: 'replyKey' } },
        top: new Set(['token', 'expiresAt', 'audience']), secrets: new Set(['token']), consts: { audience: 'edge-rest' },
    }],
    ['adoptKey', '201', {
        role: 'the adoption (a new key with its secret, the old one revoked in replaced)', reply: null,
        top: new Set([...KEY_METADATA, 'apiKey', 'secretShown', 'replaced', 'readSpacesDropped']), secrets: new Set(['apiKey']), consts: {},
        replaced: new Set(['keyId', 'revokedAt']),
    }],
    ['createKey', '201', {
        role: 'the delivery of a key (gbk_)', reply: null,
        top: new Set([...KEY_METADATA, 'apiKey', 'secretShown', 'readSpacesDropped']), secrets: new Set(['apiKey']), consts: {},
    }],
    ['createSession', '201', {
        role: 'the delivery of a session (gbs_)', reply: null,
        top: new Set(['bearer', 'closure', 'expiresAt', 'use']), secrets: new Set(['bearer']), consts: {},
    }],
    ['oauthToken', '200', {
        role: "the delivery of the authorization server's token (gbe_, audience edge-mcp, OAuth 2.1 on TLS)", reply: null,
        top: new Set(['access_token', 'token_type', 'expires_in', 'refresh_token', 'scope']),
        secrets: new Set(['access_token', 'refresh_token']), consts: { token_type: 'Bearer' },
    }],
];

/** The session's delivery before the administrator's session: its bearer and its end. */
export const SESSION_ROLE_BEFORE_USE: ResponseRole = {
    role: 'the delivery of a session (gbs_)', reply: null,
    top: new Set(['bearer', 'closure', 'expiresAt']), secrets: new Set(['bearer']), consts: {},
};

/** The core's encrypted reply, gbcrep/1: a compact JWE of five segments, the encrypted key empty. */
export const JWE_COMPACT_EMPTY_KEY = '^[A-Za-z0-9_-]+\\.\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$';
export const B64URL_43 = '^[A-Za-z0-9_-]{43}$';
/** The routes of the core that answer content: an encrypted form alone, never the masked in clear. */
export const CONTENT_REPLY_OPS = new Set(['search', 'readHistory', 'readMaskedHistory', 'sendMessage', 'proposeErasure', 'listIdentities', ...OPENED_TOOL_OPS]);
export const HISTORY_OPS = new Set(['readHistory', 'readMaskedHistory']);
export const JOB_STATUS_OPS = new Set(['getJob', 'edgeGetJob']);
export const EDGE_CONSENT: Readonly<Record<string, ReadonlySet<string>>> = {
    edgeIngestMemory: new Set(['masked']), edgeSearch: new Set(['masked', 'clear']), edgeListIdentities: new Set(['masked', 'clear']),
};
export const OAUTH_OPS = new Set(['oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken']);
/**
 * The pages a browser is served, by operation and status, closed: the authorization server's consent page alone, the provider's
 * return's 200. The boundary writes a page wherever the declaration holds one (services/core/src/http/server.ts), so a page declared
 * anywhere else would be served.
 */
export const PAGES: Readonly<Record<string, readonly string[]>> = { oauthCallback: ['200'] };
export const JOB_RETENTION_SECONDS = 86400;
export const PLANE_HOSTS: Readonly<Record<string, readonly [string | null, boolean]>> = {
    core: ['https://api.{domain}', true],
    edge: ['https://edge.{domain}', true],
    internal: [null, false],
};
export const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

/** The documents of the planes, as the declaration names them. */
export const PLANE_DOCUMENTS = ['openapi-core.json', 'openapi-edge.json', 'openapi-internal.json'];
