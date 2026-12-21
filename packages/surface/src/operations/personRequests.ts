// A person's requests about herself: she asks her erasure, by an identity or by her account, or a veto between two, and reads its state; an administrator
// lists the project's open requests, acts with the operations that exist -- proposeErasure and confirmErasure, vetoIdentities -- and closes each,
// done or refused. The request erases, links or splits nothing itself. She asks as a member of the project, with her session, or as an end
// user, through her app's key; on no MCP, as the erasure's operations.

import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { ErasureRequest, PersonRequest, PersonRequestClosure, PersonRequestPage, VetoRequest } from '../schemas/personRequests.ts';
import { REQUEST_PROOF_CODES, boundaryProblem, json, problems } from './shared.ts';

const requests = {
    tags: ['person-requests'],
    'x-gb-plane': 'core',
    'x-gb-unit': 'end-user',
    'x-gb-stability': 'preview',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-mcp': false,
} as const;

/** Who asks: a member with her session, any use, or an end user through her app's key, GB-End-User the id minted for her. */
const asker = { ...requests, 'x-gb-credential': 'bound', security: [{ session: [] }, { apiKey: [] }], 'x-gb-session-use': 'any' } as const;

const ASKED = "A member of the project -- its owner, an administrator or a member of a live Space -- with her session and its request proof, or an "
    + "end user through her app's key with GB-End-User, its request proof covering the header; a key of another project, or a session of no member, "
    + '403 not_a_member, an end user no row of the key\'s app holds 404 end_user_not_found. Each identity is one the project holds, as the '
    + "administrators' operations on it take it, 404 identity_not_found otherwise. The request is kept with who asked and when, and the same "
    + 'request asked again by the same person is the same request, 201 and its state, an erasure under way or not; it erases, links or splits '
    + "nothing itself. A new request asked while a step of an erasure in the project holds its erasure mark -- its stores' or its identities', "
    + "hers or another person's -- is 503 unavailable at once, nothing written, and no asking waits on an erasure; a request asked before her "
    + "erasure's identities' step loses her identities to it, and one asked after finds them no more. A credential's askings are limited, 429 "
    + 'past it, before any statement.';

const ASK_COST = "1 statement, 2 round trips for a member: her session and her facts read beside the write, the identities and the request "
    + "asked before read, the project's erasure mark held FOR SHARE, refused at once where an erasure holds it, where she may ask them and the "
    + 'request is new, the request written; 2 statements, 4 round trips for an end user: the key read by its digest with her row, the identities '
    + 'and the request asked before; the request written under the key read again. Asked again, 1 and 2 for either, no mark held; a statement '
    + 'more, asked once more, where another asking of it was met in flight';

const ASK_ERRORS = [
    'invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'project_not_found', 'end_user_not_found',
    'identity_not_found', 'rate_limited', 'unavailable',
] as const;

export const askErasure: Operation = {
    ...asker,
    method: 'post',
    path: '/v1/projects/{projectId}/erasure-requests',
    operationId: 'askErasure',
    summary: "A person asks the project's administrators for her erasure, naming one of her identities, or her account for what she wrote, a request they act on or refuse: a member "
        + "with her session, an end user through her app's key and GB-End-User.",
    description: `${ASKED} Her account is a member's alone to name, her session saying whose it is: through an app's key it is 400 invalid_request, its issue `
        + "account_of_a_member, since an end user is deleted by her app's key (deleteEndUser).",
    parameters: [param('ProjectId'), param('RequestProof'), param('EndUser')],
    requestBody: { required: true, content: json(ErasureRequest) },
    responses: { '201': { description: 'The request.', content: json(PersonRequest) }, ...problems('400', '401', '403', '404', '429', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb requests erasure <identity>',
    'x-gb-round-trips': ASK_COST,
    'x-gb-next-step': "Follow the request by its requestId (getPersonRequest): the project's administrators propose and confirm the erasure, or refuse "
        + 'it, and close the request.',
    'x-gb-errors': [...ASK_ERRORS],
};

export const askVeto: Operation = {
    ...asker,
    method: 'post',
    path: '/v1/projects/{projectId}/veto-requests',
    operationId: 'askVeto',
    summary: "A person asks the project's administrators for a veto between two identities, that they are not one entity, a request they act on or "
        + "refuse: a member with her session, an end user through her app's key and GB-End-User.",
    description: `${ASKED} A pair of one identity twice is 400.`,
    parameters: [param('ProjectId'), param('RequestProof'), param('EndUser')],
    requestBody: { required: true, content: json(VetoRequest) },
    responses: { '201': { description: 'The request.', content: json(PersonRequest) }, ...problems('400', '401', '403', '404', '429', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb requests veto <identity> <other>',
    'x-gb-round-trips': ASK_COST,
    'x-gb-next-step': 'Follow the request by its requestId (getPersonRequest): an administrator vetoes the pair (vetoIdentities) or refuses it, and closes the request.',
    'x-gb-errors': [...ASK_ERRORS],
};

export const getPersonRequest: Operation = {
    ...asker,
    method: 'get',
    path: '/v1/projects/{projectId}/person-requests/{requestId}',
    operationId: 'getPersonRequest',
    summary: "A person reads the state of a request she asked, open, done or refused, with the credential she asked it with: her session, or her "
        + "app's key and GB-End-User.",
    description: "Who asked it, as she asked it: the member's session, or her app's key with GB-End-User the end user she is; any other request, "
        + "another person's among them, is 404 person_request_not_found.",
    parameters: [param('ProjectId'), param('PersonRequestId'), param('RequestProof'), param('EndUser')],
    responses: { '200': { description: 'The request.', content: json(PersonRequest) }, ...problems('400', '401', '403', '404', '429', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb requests get <requestId>',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'While it is open, ask again later; done or refused, its administrators decided it, and a new request asks again (askErasure, askVeto).',
    'x-gb-errors': [
        'invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'project_not_found', 'end_user_not_found',
        'person_request_not_found', 'rate_limited', 'unavailable',
    ],
};

/** What an administration of the requests refuses besides its own: the proof, the credential and the administrator. */
const ADMINISTERED = [
    ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'unavailable',
] as const;

export const listPersonRequests: Operation = {
    ...requests,
    'x-gb-credential': 'bound-session',
    security: [{ session: [] }],
    method: 'get',
    path: '/v1/projects/{projectId}/person-requests',
    operationId: 'listPersonRequests',
    summary: "The project's open requests, oldest first, each with who asked and when, what its administrators act on: an administrator's "
        + 'session, of either use.',
    description: 'Whoever administers the project, with either session; a page at a time, its cursor the last request of the page before.',
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: { '200': { description: 'A page of the open requests.', content: json(PersonRequestPage) }, ...problems('400', '401', '403', '404', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb requests list',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Act on each with the operation it asks -- proposeErasure and confirmErasure, or vetoIdentities --, then close it, done or '
        + 'refused (closePersonRequest).',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED],
    'x-gb-session-use': 'any',
};

export const closePersonRequest: Operation = {
    ...requests,
    'x-gb-credential': 'bound-session',
    security: [{ session: [] }],
    method: 'post',
    path: '/v1/projects/{projectId}/person-request-closures',
    operationId: 'closePersonRequest',
    summary: 'Closes an open request of a person, done or refused, with its audit line, what an administrator says of it once acted on or not: '
        + "an administrator's session of the administration.",
    description: "The administrator's session and its request proof. The closure names the request and never her; it erases, links or splits "
        + 'nothing, which the operations that do are asked for. A request the project does not hold is 404 person_request_not_found, one closed '
        + 'already 409 person_request_closed.',
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: { required: true, content: json(PersonRequestClosure) },
    responses: { '200': { description: 'The request, closed.', content: json(PersonRequest) }, ...problems('400', '401', '403', '404', '409', '503'), ...boundaryProblem() },
    'x-gb-cli': 'gb requests close <requestId>',
    'x-gb-round-trips': '1 statement, 2 round trips: the caller read again behind their lock, the request closed and its audit line',
    'x-gb-next-step': 'Its asker reads it closed (getPersonRequest) and asks anew for more; read on the open ones with listPersonRequests.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'admin_session_required', 'person_request_not_found', 'person_request_closed'],
    'x-gb-session-use': 'admin',
};
