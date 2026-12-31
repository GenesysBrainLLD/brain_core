// The state of a job, and the description of the surface: the core's two operations, and the edge's two,
// which the masker serves.

import { JOB_FIELDS, JOB_FIELDS_ASKED } from '../../../masker-wire/src/index.ts';
import { z } from '../zod.ts';
import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { Job } from '../schemas/jobs.ts';
import { JOB_READ, REQUEST_PROOF_CODES, boundaryProblem, edgeProblem, etag, json, problems } from './shared.ts';

/** The job's fields `?fields=` selects among, jobId and state always: the properties of Job, the channel's closed list (packages/masker-wire). */
export { JOB_FIELDS };

/** The fields of a job that are never answered, under any name. */
const NEVER_FIELDS = ['body', 'request', 'content', 'payload'];

const jobAnswer = (description: string) => ({
    description,
    headers: { 'Retry-After': { description: 'While the job is queued or running: the seconds before asking again.', schema: z.number().int() } },
    content: json(Job),
});

export const getJob: Operation = {
    method: 'get',
    path: '/v1/projects/{projectId}/jobs/{jobId}',
    operationId: 'getJob',
    tags: ['jobs'],
    summary: "A job's state: visible to the actor that enqueued it, the same 404 for anyone else.",
    description: "Its window is its row's life: a day at least past the job's end, until the sweep takes the row, the "
        + "window of the operation's key. With ?fields= the fields chosen, jobId and state always; without it, all of them but laterStages. "
        + "Never the job's body, which the row holds while the job waits or runs. The outcome is the worker's own, by "
        + "state (JobOutcome). The job is the write's own, its version's first stage. How far that version has come past it is answered to "
        + 'whoever asks, ?fields=state,outcome,laterStages; Retry-After says nothing of it: whoever waits for it asks again at its own pace. '
        + 'HEAD is this GET without its body, at its cost: the same statement. '
        + 'Whoever administers the project sees the jobs of its keys too.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('JobId'), param('RequestProof'), param('Fields')],
    responses: {
        '200': jobAnswer('The job.'),
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/0',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-fields': [...JOB_FIELDS],
    'x-gb-fields-always': ['jobId', 'state'],
    'x-gb-fields-asked': [...JOB_FIELDS_ASKED],
    'x-gb-fields-of': '#/components/schemas/Job',
    'x-gb-never-fields': NEVER_FIELDS,
    'x-gb-cli': 'gb jobs get',
    'x-gb-mcp': 'genesysbrain_get_job',
    'x-gb-round-trips': '1 statement, 2 round trips; HEAD the same',
    'x-gb-next-step': JOB_READ,
    'x-gb-errors': ['invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'job_not_found', 'unavailable', 'operation_not_permitted', 'data_session_required', 'rate_limited'],
    'x-gb-session-use': 'data',
};

export const edgeGetJob: Operation = {
    method: 'get',
    path: '/v1/projects/{projectId}/jobs/{jobId}',
    operationId: 'edgeGetJob',
    tags: ['jobs'],
    summary: "A job's state at the edge: for whoever enqueued it there, and for the hosted MCP's state tool.",
    description: "The core's answer, with the unbound credential, its laterStages where ?fields= names them: one read-only call from the masker to the core, one "
        + 'statement. The same 404 job_not_found for a job absent, swept or another\'s. A bound credential is 401 '
        + 'bound_credential_requires_request_proof.',
    security: [{ edgeToken: [] }],
    parameters: [param('ProjectId'), param('JobId'), param('Fields')],
    responses: {
        '200': jobAnswer('The job.'),
        ...problems('400', '401', '404', '429', '503'),
        ...edgeProblem(),
    },
    'x-gb-plane': 'edge',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'unbound',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-fields': [...JOB_FIELDS],
    'x-gb-fields-always': ['jobId', 'state'],
    'x-gb-fields-asked': [...JOB_FIELDS_ASKED],
    'x-gb-fields-of': '#/components/schemas/Job',
    'x-gb-never-fields': NEVER_FIELDS,
    'x-gb-cli': false,
    'x-gb-mcp': 'genesysbrain_get_job',
    'x-gb-round-trips': '1 statement, 2 round trips; 1 read-only call from the masker to the core',
    'x-gb-next-step': JOB_READ,
    'x-gb-errors': ['invalid_request', 'bound_credential_requires_request_proof', 'unauthorized', 'job_not_found', 'rate_limited', 'unavailable'],
};

export const getSurface: Operation = {
    method: 'get',
    path: '/v1/openapi.json',
    operationId: 'getSurface',
    tags: ['surface'],
    summary: "This surface's description, emitted from its declaration.",
    description: "The core's document as it is served: its operations, each with the requirements in force. Emitted once, never "
        + 'per request. The edge serves its own; the internal document is never served.',
    security: [],
    responses: {
        '200': { description: 'This document.', headers: etag(), content: json(z.looseObject({})) },
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/0',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'none',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb describe',
    'x-gb-mcp': false,
    'x-gb-round-trips': '0 statements',
    'x-gb-next-step': 'Call each operation as it declares it, with its credential and its proof; the edge serves its own (getEdgeSurface).',
    'x-gb-errors': [],
};

export const getEdgeSurface: Operation = {
    method: 'get',
    path: '/v1/openapi.json',
    operationId: 'getEdgeSurface',
    tags: ['surface'],
    summary: "The edge's description, emitted from the same declaration.",
    description: "The edge's document, served by the masker at the core's path: who uses the edge without an SDK has its "
        + 'description there. Static, with an ETag.',
    security: [],
    responses: {
        '200': { description: 'This document.', headers: etag(), content: json(z.looseObject({})) },
        ...edgeProblem(),
    },
    'x-gb-plane': 'edge',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'none',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': '0 statements',
    'x-gb-next-step': 'Call each operation it describes with an edge credential (createEdgeToken), no proof and no envelope; the hosted MCP answers its tools at /mcp.',
    'x-gb-errors': [],
};
