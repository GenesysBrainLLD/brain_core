// An app's end users: the id the server mints for the app whose API key asks, the only form GB-End-User takes, and her deletion, with what she
// wrote. A key alone asks either, with its request proof and an empty body, and a session never does: an end user is an app's, and the app
// keeps which of its users each id is.

import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { EndUser } from '../schemas/endUsers.ts';
import { REQUEST_PROOF_CODES, boundaryProblem, json, problems } from './shared.ts';

/** Both operations': an app's key alone, under its request proof. */
const endUsers = {
    tags: ['end-users'],
    security: [{ apiKey: [] }],
    'x-gb-plane': 'core',
    'x-gb-unit': 'end-user',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-mcp': false,
} as const;

export const createEndUser: Operation = {
    ...endUsers,
    method: 'post',
    path: '/v1/projects/{projectId}/end-users',
    operationId: 'createEndUser',
    summary: "Mints an end user of the key's app: the server's id, eu_ and 24 lowercase hex, which GB-End-User names from then on.",
    description: "An API key of the project alone, with its request proof and no body; the end user is the key's app's, and a session is 403 "
        + 'api_key_required, a key of another project 403 not_a_member. The id is the server\'s, and its row holds it and the app, nothing of '
        + 'the person: the app keeps which of its users each id is. Asked again with the same Idempotency-Key, by a key of the same app, the '
        + 'same 201 and the end user of the first time, for as long as she lives. A key\'s mints are limited, 429 past it.',
    parameters: [param('ProjectId'), param('RequestProof'), param('IdempotencyKey')],
    responses: {
        '201': { description: 'The end user.', content: json(EndUser) },
        ...problems('400', '401', '403', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb end-users create',
    'x-gb-round-trips': "2 statements, 4 round trips: the key read by its digest, with the end user its operation minted; the end user written "
        + 'under the key read again. Asked again, 1 statement and 2 round trips; a statement more, the operation read again, where another of it '
        + 'was met in flight',
    'x-gb-next-step': "Name her by its endUserId in GB-End-User on the key's requests for her; delete her, with what she wrote, by deleteEndUser.",
    'x-gb-errors': [
        'idempotency_key_required', 'malformed_idempotency_key', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'api_key_required',
        'not_a_member', 'rate_limited', 'unavailable',
    ],
};

export const deleteEndUser: Operation = {
    ...endUsers,
    method: 'delete',
    path: '/v1/projects/{projectId}/end-users/{endUserId}',
    operationId: 'deleteEndUser',
    summary: "Deletes an end user of the key's app, by a key that may write, with what she wrote: from its commit no request names her, and the worker deletes the rest after it.",
    description: "An API key of her app that may write, `ingest` among its operations, with its request proof and no body: a session is 403 api_key_required, a key that may "
        + 'not write 403 operation_not_permitted, a key of another project 403 not_a_member, an end user of another app, of none or deleted already 404 end_user_not_found. Her row is marked in the request: GB-End-User that names her is '
        + '404 end_user_not_found from then on, under any key, so that no reader reads what she wrote. What she wrote goes after the request, in '
        + 'the worker, some four minutes later -- no request begun before is in flight then, a chat turn that asks for an answer among them --: her documents, each as its '
        + 'deletion takes it, with what was derived of them, her pages in flight, her conversations with their threads, her memory ids; then her row. Her requests stay '
        + 'without her, and a type her documents created that another\'s record names stays for its contract, with none of the text they gave it. What the project\'s memories say of her as a '
        + 'person, in others\' writes, stays: her erasure as a person is the administrators\' (confirmErasure), whom she or a member asks. A line of the deletions\' audit '
        + 'says the key\'s lineage, the kind and the instant, never whom. A key\'s deletions are limited, 429 past it.',
    parameters: [param('ProjectId'), param('EndUserId'), param('RequestProof')],
    responses: { '204': { description: 'Deleted.' }, ...problems('401', '403', '404', '429', '503'), ...boundaryProblem() },
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb end-users delete',
    'x-gb-round-trips': '2 statements, 4 round trips: the key read by its digest with her row; her row marked under the key read again, with its audit line',
    'x-gb-next-step': "What others' writes say of her stays until a member asks her erasure as a person (askErasure), which the administrators confirm (confirmErasure).",
    'x-gb-errors': [...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'api_key_required', 'operation_not_permitted', 'not_a_member', 'end_user_not_found', 'rate_limited', 'unavailable'],
};
