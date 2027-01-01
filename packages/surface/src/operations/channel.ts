// The internal channel masker -> core: what the edge in the masker asks of the core for a client that does not seal, on the internal
// listener's mTLS and the masker's service identity alone -- the ingest's admission, a job's read and a credential's, the masked ingest
// the admission's ticket leads to (content.ts, internalIngestMasked); the search's admission and the search its ticket leads to, an
// answer and its reason there; an administrator's list of a project's identities. Their wire is the channel's (packages/masker-wire/src/
// edge.ts), which each side holds to its shape: the bodies here are described, the routes validate them.

import { z, annotate } from '../zod.ts';
import type { Operation } from '../model.ts';
import { boundaryProblem, json, problems } from './shared.ts';

const described = (description: string) => ({ required: true, content: json(annotate(z.looseObject({}), { description })) });

export const internalEdgeAdmit: Operation = {
    method: 'post',
    path: '/v1/edge/admission',
    operationId: 'internalEdgeAdmit',
    tags: ['internal'],
    summary: "The edge's admission of an ingest: the edge credential by its bearer's SHA-256, its subject's write gate, what the masking carries, and the ticket the enqueue takes.",
    description: 'The body is { credentialDigest, audience, projectId, spaceId, operation: ingest, idempotencyKeyDigest }: the SHA-256 of the '
        + "bearer in lowercase hex, never the bearer; the audience of the edge's route, edge-rest or edge-mcp. A call of the hosted MCP's, whose host "
        + 'gives no key, has sameCall in place of idempotencyKeyDigest: every key the same call may have been written under, its own first, each '
        + "{ keyDigest, memories }, drawn of the call for no caller and made the credential's caller's in the statement. One statement: the credential "
        + "read through its mother or its family, its subject's write facts, the workspace's roots, the Space's current epoch and its wraps, the "
        + "job of the operation's key, or of whichever of a call's keys it was written under, the names the registry knows and the project's vetoes; the "
        + "logout clock, the order the ticket carries; and the "
        + "subject's logout epoch's row written at 0 where the statement's snapshot holds none, its one write. The answer: { subject, ticket, ticketExpiresAt, "
        + "currentEpoch, roots, epochKeys, knownIdentities, vetoes, registryGeneration, job, limits, host }, the ticket gbtk1, 300 s; limits, the MCP host's app's in the project, and host, its "
        + "family's client id, what the edge's rate keys a host by. A digest a bound credential holds is 401 bound_credential_requires_request_proof.",
    security: [{ maskerService: [] }],
    requestBody: described('The admission (packages/masker-wire/src/edge.ts, EdgeAdmitRequest), which the route validates.'),
    responses: {
        '200': { description: 'Admitted: the ticket and what the masking carries.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeAdmitAnswer.' })) },
        ...problems('400', '401', '403', '404', '409', '423', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement, 2 round trips: no row lock; one write, the subject's logout epoch's row at its first admission, none after",
    'x-gb-next-step': "The masker masks the write and sends it to the masked ingest (internalIngestMasked) with the ticket, before the ticket's end.",
    'x-gb-errors': [
        'invalid_request', 'unauthorized', 'bound_credential_requires_request_proof', 'not_a_member', 'project_not_found', 'project_not_active',
        'project_frozen', 'space_not_found', 'space_rekeying', 'unavailable',
    ],
};

export const internalEdgeGetJob: Operation = {
    method: 'post',
    path: '/v1/edge/job',
    operationId: 'internalEdgeGetJob',
    tags: ['internal'],
    summary: "The edge's read of a job's state: the edge credential by its bearer's SHA-256 and the job its subject sees.",
    description: 'The body is { credentialDigest, audience, projectId, jobId, fields? }. Safe: one statement, no lock, no write. The same 404 '
        + "job_not_found for a job absent, swept or another's. The answer: { job, retryAfterSeconds?, subject, limits, host }, the job as getJob "
        + "answers it, and its caller, as the admission's: limits the MCP host's app's in the job's project, host its family's client id.",
    security: [{ maskerService: [] }],
    requestBody: described('The read (packages/masker-wire/src/edge.ts, EdgeJobRequest), which the route validates.'),
    responses: {
        '200': { description: 'The job.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeJobAnswer.' })) },
        ...problems('400', '401', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips: no lock, no write',
    'x-gb-next-step': "The masker answers the edge's caller with the job, its Retry-After the retryAfterSeconds it names.",
    'x-gb-errors': ['invalid_request', 'unauthorized', 'bound_credential_requires_request_proof', 'job_not_found', 'unavailable'],
};

export const internalEdgeCredential: Operation = {
    method: 'post',
    path: '/v1/edge/credential',
    operationId: 'internalEdgeCredential',
    tags: ['internal'],
    summary: "The edge's read of a credential alone: the edge credential by its bearer's SHA-256, live for its audience, or why not.",
    description: 'The body is { credentialDigest, audience }. What the hosted MCP reads before a method no other call admits -- its '
        + 'description, an older host\'s initialize or ping, its tools, a notification --, so that a credential dead, of another audience or never minted is 401 there too (MCP '
        + "2026-07-28, the authorization: an invalid token is answered 401). Safe: one statement, no lock, no write. The answer: { subject, "
        + "limits, host }, the caller the edge holds the call to: limits the strictest of the MCP host's apps among the projects its subject "
        + 'owns, host its family\'s client id.',
    security: [{ maskerService: [] }],
    requestBody: described('The read (packages/masker-wire/src/edge.ts, EdgeCredentialRequest), which the route validates.'),
    responses: {
        '200': { description: 'The credential live.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeCredentialAnswer.' })) },
        ...problems('400', '401', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips: no lock, no write',
    'x-gb-next-step': 'The masker answers the method it read the credential for; a 401 tells the host to authorize again.',
    'x-gb-errors': ['invalid_request', 'unauthorized', 'bound_credential_requires_request_proof', 'unavailable'],
};

export const internalEdgeListSpaces: Operation = {
    method: 'post',
    path: '/v1/edge/spaces',
    operationId: 'internalEdgeListSpaces',
    tags: ['internal'],
    summary: "The edge's read of the Spaces an edge credential's person may read in a project, as listSpaces answers them.",
    description: 'The body is { credentialDigest, audience, projectId }. Safe: one statement, no lock, no write: the credential, the project and '
        + "its subject's candidates, as the search's admission reads them, each decided by the search's read gate alone. The answer: { data, "
        + "subject, limits, host }, data as listSpaces answers it, and its caller, as the admission's: limits the MCP host's app's in the project.",
    security: [{ maskerService: [] }],
    requestBody: described('The read (packages/masker-wire/src/edge.ts, EdgeSpacesRequest), which the route validates.'),
    responses: {
        '200': { description: 'The Spaces.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeSpacesAnswer.' })) },
        ...problems('400', '401', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': 'mcp',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips: no lock, no write',
    'x-gb-next-step': "The masker answers the edge's caller with data, as listSpaces answers it.",
    'x-gb-errors': ['invalid_request', 'unauthorized', 'bound_credential_requires_request_proof', 'project_not_found', 'unavailable'],
};

export const internalEdgeListIdentities: Operation = {
    method: 'post',
    path: '/v1/edge/identity-list',
    operationId: 'internalEdgeListIdentities',
    tags: ['internal'],
    summary: "The edge's read of a project's identities for its administrator, as listIdentities reads them, and asked in clear what their rendering opens.",
    description: 'The body is { credentialDigest, audience, projectId, limit, cursor, clear, pairs }: the audience edge-rest alone, a REST child\'s, '
        + "an MCP host's never; the page's size, 1 to 100, and its cursor, each null where the query named none; whether it is asked in clear; how many "
        + "pairs, 0 to 100, none asked masked. Safe: 2 statements, no lock: the credential with its subject's facts of the project -- its administrator "
        + 'alone reads on, a member 403 operation_not_permitted, another person 403 not_a_member --; then the page, and asked in clear, in the same '
        + 'statement, the writings that name its identities, their wraps, the levels again and the audit line, its one write, and asked with pairs '
        + "the newest generation's sealed state, its roots, the inputs given and each name identity's first writing. The answer: { page, forms, "
        + "rendering, pairs, subject, limits, host }: the page as listIdentities masks it, with the request's presentation and the pairs it renders; "
        + "the namespaces of each identity's form slots; the material their rendering opens, none where no family is let out; and what the pairs "
        + 'are read off, where it renders pairs a state keeps. A digest a bound credential holds is 401 bound_credential_requires_request_proof.',
    security: [{ maskerService: [] }],
    requestBody: described('The read (packages/masker-wire/src/edge.ts, EdgeIdentityListRequest), which the route validates.'),
    responses: {
        '200': { description: 'The page.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeIdentityListAnswer.' })) },
        ...problems('400', '401', '403', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': 'classes',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': '2 statements, 4 round trips, no lock: asked in clear, the audit line, its one write, in the second',
    'x-gb-next-step': "The masker renders the page's forms where it was asked in clear, in its TLS, and answers the edge's caller.",
    'x-gb-errors': [
        'invalid_request', 'unauthorized', 'bound_credential_requires_request_proof', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'unavailable',
    ],
};

export const internalEdgeAdmitSearch: Operation = {
    method: 'post',
    path: '/v1/edge/search-admission',
    operationId: 'internalEdgeAdmitSearch',
    tags: ['internal'],
    summary: "The edge's admission of a search: the edge credential by its bearer's SHA-256, its subject's read gate on every Space named, what the question's masking carries, and the ticket the search takes.",
    description: 'The body is { credentialDigest, audience, projectId, spaceIds }: the SHA-256 of the bearer in lowercase hex, never the bearer; '
        + "the audience of the edge's route, edge-rest or edge-mcp; the Spaces the question reads, 1 to 50, in its order. One statement: the "
        + "credential read through its mother or its family, the project, its subject's candidates -- every live Space with the membership in it "
        + "and its epoch --, the workspace's roots, the project's vetoes and the registry's generation, and an MCP host's app in the project; the Spaces named "
        + "compared with the candidates and the request's read gate decided once, in memory, a Space the subject may not read refusing the whole "
        + "search, 403 not_a_member by its position in spaceIds (spacePositions), never its name. Once admitted, the project's vocabulary summary in "
        + "a statement of its own. The answer: { subject, limits, host, ticket, ticketExpiresAt, currentEpoch, roots, knownIdentities, vetoes, "
        + 'registryGeneration, vocabulary }, the ticket gbtk1 of a search, 300 s, naming the subject, the project, the Spaces admitted and the '
        + "registry's generation the statement read; "
        + "currentEpoch the first Space's, what an answer's continuation binds. Safe: no lock, no write. A digest a bound credential holds is "
        + '401 bound_credential_requires_request_proof.',
    security: [{ maskerService: [] }],
    requestBody: described("The search's admission (packages/masker-wire/src/edge.ts, EdgeSearchAdmitRequest), which the route validates."),
    responses: {
        '200': { description: 'Admitted: the ticket and what the masking carries.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeSearchAdmitAnswer.' })) },
        ...problems('400', '401', '403', '404', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': 'IR-3',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement, 2 round trips, no lock and no write; the vocabulary summary's, 2 more, once the gate admitted",
    'x-gb-next-step': "The masker masks the question and searches with the ticket (internalEdgeSearch), before the ticket's end.",
    'x-gb-errors': [
        'invalid_request', 'unauthorized', 'bound_credential_requires_request_proof', 'not_a_member', 'project_not_found', 'project_not_active',
        'space_not_found', 'unavailable',
    ],
};

export const internalEdgeSearch: Operation = {
    method: 'post',
    path: '/v1/edge/search',
    operationId: 'internalEdgeSearch',
    tags: ['internal'],
    summary: "The edge's search: the question the masker masked, searched under the read its admission's ticket names, the rows masked as stored.",
    description: 'The body is { projectId, spaceIds, question, limit, fields, want, continuation, carry }: the project and the Spaces the '
        + "request named, which the ticket's must be; the question masked; how many rows, 1 to 10, and which fields, each or null; what the "
        + "search wants, rows, an answer or its reason; for an answer or its reason the continuation the masker sealed for the request and "
        + "what each of its completions carries, exactly the roots, the known identities and the project's vetoes, each null for rows; the "
        + "question's anchors the core reads from the masked question itself. GB-Admission-Ticket, a search's ticket of internalEdgeAdmitSearch: "
        + "none, forged, past its end, an ingest's or another request's, 401 channel_refused before the body. The question's vector by the "
        + "queries' embedder, then the search's one statement under the subject's read of the ticket's Spaces alone, at the ticket's "
        + "generation, which reads the rows' source too for an answer or its reason; for an answer or its "
        + "reason, the sealed search's answer (search), under the same read and generation, its deadline the answer's, 90 s from the turn, its "
        + "completions and computations on the core's channel to the masker under the continuation. The answer: { data, partial }, the rows "
        + 'masked as stored, the fields asked, at most the limit, and for an answer or its reason its member answer. Asked in clear, where the '
        + "levels are read again the edge credential the ticket names no longer live is 401 unauthorized, and a Space its subject no longer "
        + 'reads 403 not_a_member: nothing in clear, no audit line.',
    security: [{ maskerService: [] }],
    parameters: [
        { name: 'GB-Admission-Ticket', in: 'header', required: true, description: "A search's ticket of the edge's admission (internalEdgeAdmitSearch).", schema: z.string() },
    ],
    requestBody: described('The search (packages/masker-wire/src/edge.ts, EdgeSearchRequest), which the route validates.'),
    responses: {
        '200': { description: 'The rows.', content: json(annotate(z.looseObject({}), { description: 'packages/masker-wire/src/edge.ts, EdgeSearchAnswer.' })) },
        ...problems('400', '401', '403', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': 'IR-4',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-masked-input': true,
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement, 2 round trips, the search's, and 1 call to the vectors' model; none for the ticket. An answer or its "
        + "reason: past them, its own as the sealed search counts them (search), each completion 1 call of the core to the masker",
    'x-gb-next-step': "The masker renders the rows asked in clear for the edge's caller, or answers them masked as stored.",
    'x-gb-errors': [
        'invalid_request', 'channel_refused', 'unauthorized', 'not_a_member', 'masker_unavailable', 'unavailable', 'answer_unavailable', 'model_provider_refused',
    ],
};
