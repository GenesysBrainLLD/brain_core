// A project's and its Spaces' creations, and the list of the Spaces a caller may read.
//
// THE CREATIONS. A project, any authenticated user with the administrator's session, who becomes its owner; a Space, whoever
// administers the project -- its owner or the holder of a live grant, as the write gate reads them. Each an administration write: the
// administrator's session, its request proof, the write conditioned on that session in the statement that makes it. The core mints the
// id, asks the masker to mint the workspace's root or the Space's first epoch key, and writes the row and the wrap in one transaction at
// READ COMMITTED; asked again with its Idempotency-Key, the project or the Space of the first time while it lives, another request under
// the key 422, and any once what it made is deleted; a masker that does not answer, 503, nothing written.
//
// THE LIST (listSpaces, edgeListSpaces): the set of Spaces a search admits, each beside its project's release of names, in one statement.

import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { Project, ProjectCreate, ReadableSpaceList, Space, SpaceCreate } from '../schemas/projects.ts';
import { KEY_CONES_READ, MEMBER_READ, REQUEST_PROOF_CODES, boundaryProblem, edgeProblem, json, problems } from './shared.ts';

/** What both creations refuse: the request, its key and its proof, the credential and its use, the key reused, the limit, the masker. */
const CREATION_CODES = [
    'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized',
    'admin_session_required', 'idempotency_key_reused', 'rate_limited', 'masker_unavailable', 'unavailable',
] as const;

/** What a project's creation refuses beside, where the installation answers to an account service. */
const ACCOUNT_CODES = ['account_required', 'not_an_account_member', 'plan_limit', 'account_suspended', 'accounts_unavailable'] as const;

const creation = {
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/1',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'bound-session',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-mcp': false,
    'x-gb-session-use': 'admin',
} as const;

export const createProject: Operation = {
    ...creation,
    method: 'post',
    path: '/v1/projects',
    operationId: 'createProject',
    tags: ['projects'],
    summary: "Creates a project: its id minted by the server, its caller its owner, its root minted by the masker and stored with it.",
    description: "Any authenticated user, with the administrator's session and its request proof; the caller becomes the project's owner. "
        + "The id is the server's, prj_ and 24 lowercase hex, in the authority's grammar. The masker mints the workspace's root, and the "
        + 'project and the root\'s wrap are written in one transaction, at READ COMMITTED, conditioned on the caller\'s session; no Space '
        + 'comes with it (POST /v1/projects/{projectId}/spaces makes one). Asked again with the same Idempotency-Key and the same body, '
        + 'the same 201, the project of the first time, for as long as it lives; another body under the key, 422 idempotency_key_reused, '
        + 'and any body once the project is deleted: the key makes it no more. '
        + 'A masker that does not answer, 503 masker_unavailable, nothing written. A caller\'s creations are limited, 429 past it. '
        + 'An installation that answers to an account service asks it for the project\'s place first: refused there, 409 account_required with the '
        + 'accounts to name one of, 403 not_an_account_member, 409 plan_limit or 403 account_suspended; without its answer, 503 '
        + 'accounts_unavailable; and nothing written.',
    security: [{ session: [] }],
    parameters: [param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(ProjectCreate) },
    responses: {
        '201': { description: 'The project, its caller its owner.', content: json(Project) },
        ...problems('400', '401', '403', '409', '422', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-cli': 'gb projects create',
    'x-gb-round-trips': "8 statements, 13 round trips, and 1 call from the core to the masker, its mint: the caller's session read, 1 statement and 2 round trips; the mint; then one transaction, BEGIN, the project with its owner's account conditioned on the session, the minting's own -- a savepoint, the project locked, its counter read, the root's wrap -- and COMMIT. Where the installation answers to an account service, 1 statement and 2 round trips more, the operation read before anything is asked, and 1 call to that service",
    'x-gb-next-step': 'Create its Spaces (createSpace), and the apps and keys its agents call with (createApp, createKey), under the projectId it answers.',
    'x-gb-errors': [...CREATION_CODES, ...ACCOUNT_CODES],
};

export const createSpace: Operation = {
    ...creation,
    method: 'post',
    path: '/v1/projects/{projectId}/spaces',
    operationId: 'createSpace',
    tags: ['projects'],
    summary: "Creates a Space of the project: its id minted by the server, its first epoch key minted by the masker and stored with it.",
    description: "Whoever administers the project alone -- its owner, or the holder of a live grant --, with the administrator's session "
        + "and its request proof; a member of a Space who administers nothing is 403 operation_not_permitted, another caller 403 not_a_member. "
        + "The id is the server's, space_ and 24 lowercase hex. The masker mints the Space's epoch key, epoch 0, and the Space and the key's "
        + 'wrap are written in one transaction, at READ COMMITTED, conditioned on the caller administering the live project. Asked again with '
        + 'the same Idempotency-Key and the same request, the same 201, the Space of the first time, for as long as it and its project live; '
        + 'another under the key, 422 idempotency_key_reused, and any once the Space or its project is deleted, the key making it no more -- '
        + 'one that names a deleted project meets its caller\'s 404 project_not_found first. A masker that does not answer, 503 '
        + 'masker_unavailable, nothing written.',
    security: [{ session: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(SpaceCreate) },
    responses: {
        '201': { description: 'The Space.', content: json(Space) },
        ...problems('400', '401', '403', '404', '422', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-cli': 'gb spaces create',
    'x-gb-round-trips': "8 statements, 13 round trips, and 1 call from the core to the masker, its mint: the administration's caller read, 1 statement and 2 round trips; the mint; then one transaction, BEGIN, the Space conditioned on the caller administering the live project, the minting's own -- a savepoint, the Space locked, its counter read, the epoch key's wrap -- and COMMIT",
    'x-gb-next-step': 'Add the people who read and write it (addMember), and name it in the spaces or readSpaces of the keys that should (createKey), '
        + 'by the spaceId it answers.',
    'x-gb-errors': [...CREATION_CODES, 'project_not_found', 'not_a_member', 'operation_not_permitted'],
};

/** What both lists of the Spaces a caller may read answer: the set a search admits, each Space decided by its read gate alone. */
const READABLE = "One statement reads the credential, the project and the candidates a search's first statement reads -- every live Space of "
    + "the project with the person's membership in it, or the Spaces of a key's two cones --, each decided in memory by the search's read gate alone: "
    + 'the owner and whoever administers the project read every live Space, a member those they are a member of, a key those of its cones that live; '
    + 'none of a project not active, none for a key that may not search. Beside each Space, its project\'s release of each name\'s family '
    + '(NameRelease), read in the same statement off its switches: which name a search may mark, known before it asks. A project absent or '
    + 'deleted is 404 project_not_found. Whole and unpaged, by id.';

export const listSpaces: Operation = {
    method: 'get',
    path: '/v1/projects/{projectId}/spaces',
    operationId: 'listSpaces',
    tags: ['projects'],
    summary: "The Spaces the caller may read in the project, each by its id, its name and its project's release of names: the very set a search admits for it.",
    description: `A person's data session or an API key, with its request proof. ${READABLE}`,
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('RequestProof')],
    responses: {
        '200': { description: 'The Spaces the caller may read.', content: json(ReadableSpaceList) },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'mcp',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb spaces list',
    'x-gb-mcp': 'genesysbrain_spaces',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': KEY_CONES_READ,
    'x-gb-errors': ['invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'data_session_required', 'project_not_found', 'rate_limited', 'unavailable'],
    'x-gb-session-use': 'data',
};

export const edgeListSpaces: Operation = {
    method: 'get',
    path: '/v1/projects/{projectId}/spaces',
    operationId: 'edgeListSpaces',
    tags: ['projects'],
    summary: "The Spaces the caller may read in the project, at the edge: for the hosted MCP's tool and whoever does not seal.",
    description: `The unbound credential's person, as listSpaces answers it: one read-only call from the masker to the core. ${READABLE} `
        + 'A bound credential is 401 bound_credential_requires_request_proof.',
    security: [{ edgeToken: [] }],
    parameters: [param('ProjectId')],
    responses: {
        '200': { description: 'The Spaces the caller may read.', content: json(ReadableSpaceList) },
        ...problems('400', '401', '404', '429', '503'),
        ...edgeProblem(),
    },
    'x-gb-plane': 'edge',
    'x-gb-unit': 'mcp',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'unbound',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': false,
    'x-gb-mcp': 'genesysbrain_spaces',
    'x-gb-round-trips': '1 statement, 2 round trips; 1 read-only call from the masker to the core',
    'x-gb-next-step': MEMBER_READ,
    'x-gb-errors': ['invalid_request', 'bound_credential_requires_request_proof', 'unauthorized', 'project_not_found', 'rate_limited', 'unavailable'],
};
