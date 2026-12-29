// The operations that carry content: the ingest, the search and the conversation -- its creation, its turns and its history, masked
// and in clear --, sealed on the core and in clear on TLS at the edge, each served once its unit (x-gb-unit) is built; and the masked
// ingest, internal, off the public listener, the masker's alone.

import { SEARCH_FIELDS, SEARCH_WRITTEN_FIELDS } from '../../../masker-wire/src/index.ts';
import { z, annotate, exclusive } from '../zod.ts';
import type { Operation, Parameter } from '../model.ts';
import { param } from '../parameters.ts';
import { EncryptedReply, RenderedReply, ReplyKeyBody, SealedEnvelope } from '../schemas/common.ts';
import {
    ChatResult, Conversation, ConversationAsked, ConversationPage, EdgeIngestRequest, EdgeSearchRequest, Forgetting, ForgettingAsked, HistoryResult, MaskedMessagePage, SearchResult,
} from '../schemas/content.ts';
import { JobAccepted } from '../schemas/jobs.ts';
import { KEY_CONES_READ, MEMBER_READ, REQUEST_PROOF_CODES, WRITE_RECEIVED, boundaryProblem, edgeProblem, json, noStore, problems } from './shared.ts';

/** The envelope's refusals, the masker's and the core's, which every sealed route answers. */
export const ENVELOPE_CODES = ['envelope_expired', 'envelope_not_yet_valid', 'envelope_invalid', 'envelope_header_mismatch', 'session_mismatch', 'ingress_key_rotated'] as const;

export const sealed = () => ({ required: true, content: { 'application/jose': { schema: SealedEnvelope } } });

/** The job's state, as the 202 of an ingest names it. */
const JOB_LOCATION = "The job's state: /v1/projects/{projectId}/jobs/{jobId}.";

const accepted = (description: string, location: string = JOB_LOCATION) => ({
    description,
    headers: { Location: { description: location, schema: z.string() } },
    content: json(JobAccepted),
});

/** The search's fields `fields` selects among, on its rows: a passage's Space, document and place, its score, its text and its document's brief. */
export { SEARCH_FIELDS };

/** What a key does where it writes in a Space it only reads: the ingest's next step, and the detail of that not_a_member, which names no Space. */
export const READ_CONE_WRITE = 'A key writes in its spaces alone: in a Space it only reads, of its readSpaces, write in one of its spaces instead, or ask an '
    + 'administrator for a new key whose spaces name it.';

export const ingestMemory: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/memories',
    operationId: 'ingestMemory',
    tags: ['memories'],
    summary: 'The sealed ingest: a family of memories, written by a job. 202 with the job.',
    description: 'The body is the gbenv/1 envelope (application/jose), op ingest and consent { mode: masked }: the masker '
        + "masks, the core enqueues. The path equals ws and sp of the envelope's protected header. Asked again with the "
        + 'same Idempotency-Key and the same request: the same 202 with the job of the first time, a day past its end, whatever the state of a '
        + "typed write's version since. A Space a key only reads, of its readSpaces, is 403 not_a_member, its detail the next step. A typed write "
        + "names a declared version of a type by its id and number in the header's sel and its payload's type, and carries records in place of a "
        + 'content: the core reads that version beside its first statement, one probe more, and the masker holds each record to its contract and '
        + 'masks the text they render; its stages write them with no model call. A tag of the grammar the payload holds, copied from a masked '
        + "read, is no literal: the header's cpy names each once, the core reads a writing that holds it of a row its writer reads in clear, and "
        + 'the masker makes it the value, masked in this Space as its own; one its writer reads in clear nowhere is 400 tag_not_readable, the '
        + "next step to write the value, a typed write's issues each path. Each value is masked as one tag of its kind at the place it is made "
        + "at, whatever the words glued to it; one whose provenance the masking cannot tell -- one value with another copied tag's, a longer "
        + "value of its kind read through it --, 400 copy_not_masked, to write it apart, in a write of its own, or the value itself; a payload "
        + 'holding other tags than cpy names, 400 copies_mismatch.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('IdempotencyKey'), param('EnvelopeProof'), param('EndUser'), param('DocumentPage'), param('Replaces')],
    requestBody: sealed(),
    responses: {
        '202': accepted('Enqueued, or the same operation asked again.'),
        ...problems('400', '401', '403', '404', '409', '413', '422', '423', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/1',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': true,
    'x-gb-sealed-payload': '#/components/schemas/IngestPayload',
    'x-gb-proof': 'envelope',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'job_finished', seconds: 86400 },
    'x-gb-cli': 'gb memories ingest',
    'x-gb-mcp': 'genesysbrain_ingest',
    'x-gb-round-trips': '2 statements, 4 round trips; 1 call from the core to the masker',
    'x-gb-next-step': READ_CONE_WRITE,
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ENVELOPE_CODES, ...REQUEST_PROOF_CODES,
        'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found',
        'project_not_active', 'project_frozen', 'space_not_found', 'space_rekeying', 'stale_epoch', 'entity_collision', 'version_open', 'document_deleted', 'memory_id_taken', 'memory_id_reserved',
        'zone_invalid', 'replaces_not_a_memory', 'replaces_itself', 'replaces_version_moved', 'idempotency_key_reused', 'idempotency_key_mismatch', 'rate_limited', 'masker_unavailable', 'unavailable', 'deadline_exceeded', 'end_user_mismatch', 'end_user_not_found',
        'body_too_large', 'content_too_long', 'data_session_required', 'type_not_found', 'type_not_declared', 'type_closed', 'selector_mismatch', 'records_invalid',
        'copies_mismatch', 'tag_not_readable', 'copy_not_masked',
    ],
    'x-gb-session-use': 'data',
};

export const search: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/search',
    operationId: 'search',
    tags: ['search'],
    summary: 'The sealed search: the passages nearest a question in the Spaces its payload names (1 to 50, the envelope\'s own first).',
    description: 'Safe and repeatable within the envelope\'s life, though a POST. rpk, the reply key, is required in the '
        + 'envelope: without it 400 reply_key_required, not a valid public P-256 JWK 400 reply_key_invalid. The rows come back '
        + 'masked, and where the payload asked for an answer or its reason (want) the answer beside them, masked as they are, its '
        + 'computed values handles, both encrypted by the core for rpk (gbcrep/1). Asked in clear, the presentation app_encrypted.v1 names each '
        + "family's exit -- on_request, or forbidden by the project's switch, the key or its app, read in the first statement and again in the "
        + "search's, with the session or the key that asked and the Spaces it reads, one withdrawn meanwhile refused, 401 unauthorized or 403 "
        + "not_a_member, nothing in clear --: rows with a family let out come back, beside the masked reply, with the masker's rendering sealed for rpk (rendered, "
        + "gbreply/1), each tag of a row beside its value or why it stays a tag, which the core relays and cannot open, the request's release in "
        + "the project's audit; an answer or its reason the same, beside its tags and handles their values, of what one statement after its "
        + "model still reads, a page replaced while it ran handed on not at all -- a declared limit: the words and numbers its model copied "
        + "into its text from a row later taken out of the reader's reach are not tracked --; none let out, the reply is masked and says "
        + "why (degradedReason). What the payload asks beside the question "
        + '-- its Spaces, rows, an answer or its reason, how many rows, which fields -- the masker reads and hands back. An answer or '
        + "its reason takes a limit of its own beside the search's, 429 rate_limited past it, and works within the request's longer "
        + "deadline, 90 s, once the masker has said what the search wants. Never a SearchResult in clear on the core's route. There "
        + 'is no "whole project": the search names its Spaces, and one the reader may not read refuses it whole, 403 not_a_member -- 404 '
        + "space_not_found for the project's owner or an administrator, and for a key's own Space that is gone --, naming its position in the "
        + "payload's spaces (spacePositions), never the Space. The payload's mark (clear) names what the answer's model is shown in clear at its last "
        + "step, and the masker alone reads it: sealed in its continuation, its names never reach the core, which reads their tags; a mark the masker "
        + 'refuses is 400 clear_refused, its issue why.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('EnvelopeProof'), param('EndUser')],
    requestBody: sealed(),
    responses: {
        '200': {
            description: 'The masked rows, and the answer where one was asked, encrypted by the core for rpk (gbcrep/1); rendered in clear, the masker\'s rendering beside them (gbreply/1).',
            headers: noStore(),
            content: json(RenderedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: SearchResult, replyKey: { in: 'envelope', member: 'rpk' }, rendered: 'gbreply/1' },
        },
        ...problems('400', '401', '403', '404', '413', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'IR-4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': true,
    'x-gb-sealed-payload': '#/components/schemas/SearchPayload',
    'x-gb-proof': 'envelope',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-fields': SEARCH_FIELDS,
    'x-gb-fields-always': SEARCH_WRITTEN_FIELDS,
    'x-gb-fields-of': '#/components/schemas/SearchRow',
    'x-gb-cli': 'gb search',
    'x-gb-mcp': 'genesysbrain_search',
    'x-gb-round-trips': "rows: the credential, the project, the reader's candidates and what the masker's call carries in 1 statement, the project's "
        + "vocabulary summary in a 2nd once the gate admitted, none where the view's summary is kept, then the search's: 3 statements and 6 "
        + "round trips for one Space or several, 2 and 4 with the view's summary kept; 1 call to the masker "
        + "(question.mask) and 1 to the vectors' model, none to the chat model; an ECDH and an AEAD in the core (gbcrep/1); rows in clear the same "
        + "statements, the search's reading what their rendering reads, the levels again and the audit line, and 1 call more to the masker "
        + "(reply.render), which seals the rendering; an answer or its reason in clear 1 statement more after its model, in the same call, "
        + "what its rendering reads, the levels again and the audit line, and the same 1 call more to the masker. Each completion of an "
        + "answer -- the direct answer, each step of the agent -- is 1 call to the masker (completion), which sends the chat model 1 request, 2 "
        + "where its answer is no JSON, and masks what it wrote; the core calls no chat model. Counted with one Space and the view's summary "
        + "kept, counts and no bounds: an answer the direct answer states, 2 statements -- the search's reads its source --, 1 question.mask, "
        + "1 completion and 1 vector; an answer passed to the agent whose answer comes before any read, 13 statements, the first context's 11 "
        + "for a question of two tags among them, 3 completions and 1 vector -- that answer sent back once, then taken --; a reason the same, "
        + "13 statements, 2 completions and 1 vector; each completion of the agent 0 to 2 statements more, the source of the rows shown that "
        + "no read has read; each further step of the agent 1 completion and its tool's: a records read about 5 statements, a search 1 "
        + "vector and 1 statement, its words masked by its step's completion, a computation 1 compute and 1 statement, more where its rows "
        + "come from table lines; the first context about 5 statements for each tag of the question it reads, 6 tags at the most",
    'x-gb-next-step': KEY_CONES_READ,
    'x-gb-errors': [
        'invalid_request', 'reply_key_required', 'reply_key_invalid', ...ENVELOPE_CODES, ...REQUEST_PROOF_CODES,
        'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'project_not_active',
        'space_not_found', 'content_too_long', 'masker_unavailable', 'unavailable', 'answer_unavailable', 'model_provider_refused',
        'rate_limited', 'deadline_exceeded', 'end_user_mismatch', 'end_user_not_found', 'data_session_required', 'unstorable_text', 'clear_refused',
    ],
    'x-gb-session-use': 'data',
};

export const edgeIngestMemory: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/memories',
    operationId: 'edgeIngestMemory',
    tags: ['memories'],
    summary: "The edge's ingest, for who does not seal: a JSON body in clear on TLS, which the masker masks; the core enqueues. 202 with the job.",
    description: 'The unbound gbe_ credential alone, audience edge-rest; no proof and no envelope. consent is { mode: '
        + 'masked } alone, and none means masked; another value is 400 invalid_request, issue consent_invalid. A body that declares '
        + 'neither speaker nor source is a person\'s document, speaker person and source document, as the member\'s session the credential '
        + 'is a child of writes; an agent writing with it declares its class, { "memoryId": "...", "content": "...", "speaker": "agent" }, '
        + 'and every reader\'s row says so. A bound '
        + 'credential is 401 bound_credential_requires_request_proof before any work on the clear text; a body of '
        + 'application/jose, a sealed client\'s, 415 unsupported_media_type before it is read. A rotation of the Space\'s epoch '
        + 'while the masker works is the masker\'s to answer: it admits and masks the request again once, and answers 503 '
        + 'unavailable, with Retry-After, if the epoch moved again. The edge\'s model busy is 503 unavailable with Retry-After. A tag of the grammar '
        + "the content holds, copied from a masked read, is no literal: the core reads a writing that holds it of a row the credential's subject "
        + 'reads in clear, and the masker makes it the value, masked in this Space as its own; one the subject reads in clear nowhere is 400 '
        + 'tag_not_readable, the next step to write the value; one whose provenance the masking cannot tell where it stands, 400 '
        + 'copy_not_masked.',
    security: [{ edgeToken: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('IdempotencyKey')],
    requestBody: { required: true, content: json(EdgeIngestRequest) },
    responses: {
        '202': accepted('Enqueued, or the same operation asked again.'),
        ...problems('400', '401', '403', '404', '409', '413', '422', '423', '429', '503'),
        ...edgeProblem(),
    },
    'x-gb-plane': 'edge',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'unbound',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'job_finished', seconds: 86400 },
    'x-gb-cli': false,
    'x-gb-mcp': 'genesysbrain_ingest',
    'x-gb-round-trips': '2 statements, 4 round trips; 2 calls from the masker to the core (the admission with its ticket, the enqueueing)',
    'x-gb-next-step': WRITE_RECEIVED,
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', 'body_too_large', 'unstorable_text',
        'bound_credential_requires_request_proof', 'unauthorized', 'not_a_member', 'project_not_found', 'project_not_active',
        'project_frozen', 'space_not_found', 'space_rekeying', 'entity_collision', 'version_open', 'document_deleted', 'memory_id_taken', 'memory_id_reserved', 'zone_invalid',
        'idempotency_key_reused', 'replaces_not_a_memory', 'replaces_itself', 'replaces_version_moved', 'content_too_long', 'rate_limited', 'unavailable', 'deadline_exceeded',
        'tag_not_readable', 'copy_not_masked',
    ],
};

export const edgeSearch: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/search',
    operationId: 'edgeSearch',
    tags: ['search'],
    summary: "The edge's search, for who does not seal: the question, its Spaces and the consent in a JSON body in clear on TLS, the rows on TLS.",
    description: 'Safe and repeatable. The unbound gbe_ credential alone; no proof and no envelope. The masker masks the question as a '
        + "sealed one is masked, and the core searches under the read its admission admitted: a Space the subject may not read refuses the "
        + "whole search, 403 not_a_member -- 404 space_not_found for the project's owner or an administrator -- naming its position in the "
        + "request's spaces (spacePositions), never the Space. Without consent, or with { mode: masked }, the rows come back masked; with { mode: "
        + "clear }, each family is answered by the project's switch -- at the hosted MCP by its host's app's level and approval too, "
        + 'HOST_UNVERIFIED for a host no administrator approved -- and the core reads those levels again as it reads the rows, which only narrow, '
        + 'with the credential and the Spaces its subject reads: one withdrawn meanwhile is 401 unauthorized or 403 not_a_member, nothing in clear; '
        + 'rows in clear are rendered by the masker in its TLS (presentation tls_clear), each row masked as stored and beside each tag of its text '
        + "and of its brief its value, or why it stays a tag (values, briefValues); where no family is let out the rows stay masked and the "
        + "presentation says why. Each request released to be rendered in clear is in the project's audit. Asked for an answer "
        + 'or its reason (want), the answer beside the rows, masked as they are, as the sealed search answers it, and in clear rendered as '
        + 'they are, beside its tags and handles their values (answer.values), read in one statement after its model -- a declared limit: the '
        + "words and numbers its model copied into its text from a row later taken out of the reader's reach are not tracked --: the masker seals for the "
        + "request the continuation its completions and computations present, and the request's deadline at the edge is the answer's, "
        + "90 s past the rows'. An answer or its reason takes a limit of its own beside the search's, its subject's and its host's, 429 "
        + 'rate_limited with Retry-After past it, before its question is masked. A bound credential is 401 bound_credential_requires_request_proof '
        + "before any work on the clear text; a body of application/jose, a sealed client's, 415 unsupported_media_type before it is read. The "
        + "edge's model busy is 503 unavailable with Retry-After. The mark (clear) names what the answer's model is shown in clear at its last step: "
        + 'the masker reads it here and seals it in its continuation, never sending it to the core; a mark it refuses is 400 clear_refused, its '
        + 'issue why.',
    security: [{ edgeToken: [] }],
    parameters: [param('ProjectId')],
    requestBody: { required: true, content: json(EdgeSearchRequest) },
    responses: {
        '200': { description: 'The rows, masked as stored, rendered beside their tags where asked in clear, and the answer where one was asked.', content: json(SearchResult) },
        ...problems('400', '401', '403', '404', '413', '429', '503'),
        ...edgeProblem(),
    },
    'x-gb-plane': 'edge',
    'x-gb-unit': 'IR-4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'unbound',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-fields': SEARCH_FIELDS,
    'x-gb-fields-always': SEARCH_WRITTEN_FIELDS,
    'x-gb-fields-of': '#/components/schemas/SearchRow',
    'x-gb-cli': false,
    'x-gb-mcp': 'genesysbrain_search',
    'x-gb-round-trips': "2 calls from the masker to the core: the admission, the credential, the project and its subject's candidates in 1 "
        + "statement and the project's vocabulary summary in a 2nd once the gate admitted; the search, its 1 statement past the ticket and 1 "
        + "call to the vectors' model: 3 statements and 6 round trips; rows in clear the same, the search's statement reading their writings, "
        + "the levels again and the audit line too. An answer or its reason: the same two calls, the continuation sealed "
        + "at the edge with no call of its own, the second call the answer's whole as the sealed search counts it past its search's "
        + 'statement, which reads the rows\' source too (search), each completion and computation a call of the core to the masker on its '
        + 'channel; in clear, 1 statement more after its model, in '
        + 'the same call, what its rendering reads, the levels again and the audit line',
    'x-gb-next-step': MEMBER_READ,
    'x-gb-errors': [
        'invalid_request', 'unstorable_text', 'bound_credential_requires_request_proof', 'unauthorized', 'not_a_member', 'project_not_found',
        'project_not_active', 'space_not_found', 'content_too_long', 'rate_limited', 'unavailable', 'answer_unavailable', 'model_provider_refused',
        'deadline_exceeded', 'clear_refused',
    ],
};

export const createConversation: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations',
    operationId: 'createConversation',
    tags: ['conversations'],
    summary: "A conversation in the Space, its author's alone: a member's, an app's, or an app's end user's.",
    description: 'Its turns (sendMessage) read the Space and remember in it; private keeps every fact they remember to its author, and offRecord '
        + 'remembers none. Its author reads the Space: a member, or a key with chat in either cone; a key naming an end user, in its write cone alone.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('RequestProof'), param('IdempotencyKey'), param('EndUser')],
    requestBody: { required: true, content: json(ConversationAsked) },
    responses: {
        '201': { description: 'The conversation: the first time, and asked again with its key.', content: json(Conversation) },
        ...problems('400', '401', '403', '404', '422', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb chat new',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement of the credential, its project, the Spaces it reads and the operation's row, and 1 writing the conversation under "
        + 'the credential read again: 2 statements and 4 round trips; asked again with its key, 1 and 2',
    'x-gb-next-step': 'Say its turns by its conversationId (sendMessage), and read its thread again masked (readMaskedHistory) or in clear (readHistory).',
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only',
        'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'project_not_active', 'space_not_found',
        'idempotency_key_reused', 'end_user_not_found', 'data_session_required', 'rate_limited', 'unavailable',
    ],
    'x-gb-session-use': 'data',
};

export const listConversations: Operation = {
    method: 'get',
    path: '/v1/projects/{projectId}/conversations',
    operationId: 'listConversations',
    tags: ['conversations'],
    summary: "The caller's own conversations in the project, a page by their ids: each with its Space, its two choices, when it was created and the place of its thread's last message.",
    description: "A conversation is its author's: a person's data session lists hers, an API key with its operation history its app's, and a key naming "
        + "an end user (GB-End-User) that end user's, never another's, an administrator's session neither. One statement reads the credential, the project, "
        + 'the Spaces it reads and the page. A conversation of a Space the caller reads no longer is left out, as its history would be refused, and the page '
        + 'is not filled up: it can hold fewer than the limit with another page after it. No text of a thread, masked or in clear, which its history '
        + 'gives. No call to the masker.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor'), param('EndUser')],
    responses: {
        '200': { description: "A page of the caller's own conversations.", headers: noStore(), content: json(ConversationPage) },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/4',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb chat list',
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Read on by nextCursor until it is null; read a thread by its spaceId and conversationId, masked (readMaskedHistory) or in clear (readHistory).',
    'x-gb-errors': ['invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'data_session_required', 'not_a_member',
        'operation_not_permitted', 'project_not_found', 'project_not_active', 'end_user_not_found', 'rate_limited', 'unavailable'],
    'x-gb-session-use': 'data',
};

export const sendMessage: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages',
    operationId: 'sendMessage',
    tags: ['conversations'],
    summary: "A turn of the conversation, sealed: its words kept in the thread, masked, and the rows or the answer it wants, encrypted for rpk (gbcrep/1).",
    description: "The envelope's operation is chat, its header naming the conversation (conv), its Space (csp, the path's and the envelope's "
        + "one Space), the turn's own id (msg, a client's memory id the client mints) and what it wants (want: rows, answer or reason), and, "
        + "where its asker publishes a fact of hers this conversation kept private after an agent's text, that fact's id (pub), and its "
        + "speaker's zone (zone: her offset from UTC at the turn, in whole minutes east of UTC, from -720 to 840, else 400 zone_invalid), "
        + "which the core reads before its first statement; its payload (ChatPayload) the masker's alone. Each fact the turn remembers is "
        + "written with its zone: the day a fact attests, on which its relative times are placed, is the turn's date there, and with no "
        + "zone its date in UTC. The conversation is its author's: another's "
        + "is 404 conversation_not_found. The masker masks the turn once, for the thread and for the question its search reads in the "
        + "conversation's Space; an answer is a search's, its model reading the conversation's last messages too, six at the most and about "
        + "6,000 characters, and, in a conversation on the record, offered the remember tool: each fact it remembers is its speaker's, in her "
        + "words, a memory of its own the worker runs the stages of, published to the Space's members unless the conversation is private, the "
        + "thread showed the model an agent's text or the credential is an end user's, the reply saying which and why; a credential that may "
        + "not write memory keeps none (not_permitted), nor a Space mid-rekey (space_rekeying). Who reads a fact is never the model's word: a "
        + "fact kept private after an agent's text is published by its asker's gesture alone, pub, which writes it again, published, bound to "
        + "the turn that names it and marked as published by its credential (400 invalid_request where pub names no fact of the conversation, "
        + "one published, or one private by the conversation's choice or an end user's). A memory its asker asks forgotten its model proposes, of "
        + "those its thread or its rows showed it -- a row with the same writer's copies of its words that the search found, what displaces a row, a "
        + "document that stands beside one or states what holds now in the place of a row's value --, its answer listing each with what it says "
        + "and who may forget it, within a bound past which it says how many documents it left out and the next step (TurnMemory); the turn "
        + "deletes none, and its asker's client deletes those she confirms "
        + "(forgetFacts). Then one write holds the turn, its answer and "
        + "its facts, masked, the turn's values sealed by the masker: a deletion "
        + "in the Space during the turn, or a person's erasure, writes nothing and answers 503 unavailable with Retry-After, the whole turn to "
        + "be asked again. Asked again with its key and the same request -- its payload, what it wants, its consent, its gesture and its zone, which the "
        + "masker's fingerprint of it binds --, its first outcome: the rows its reply showed, read again as its reader reads them now, in clear "
        + "rendered under its envelope, and its answer and what it remembered as stored; a row of a page written again since, or one its reader "
        + "reads no longer, is none. Another request under the key, or the key naming another turn, is 422 idempotency_key_reused, and a turn's "
        + "id another turn of the conversation holds 409 memory_id_taken.",
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('ConversationId'), param('EnvelopeProof'), param('IdempotencyKey'), param('EndUser')],
    requestBody: sealed(),
    responses: {
        '200': {
            description: 'The rows and the answer, encrypted by the core for rpk (gbcrep/1); rendered in clear, the masker\'s rendering beside them (gbreply/1).',
            headers: noStore(),
            content: json(RenderedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: ChatResult, replyKey: { in: 'envelope', member: 'rpk' }, rendered: 'gbreply/1' },
        },
        ...problems('400', '401', '403', '404', '409', '410', '413', '422', '423', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': true,
    'x-gb-sealed-payload': '#/components/schemas/ChatPayload',
    'x-gb-proof': 'envelope',
    'x-gb-idempotency': 'required',
    'x-gb-idempotency-window': { basis: 'row_lifetime', seconds: 0 },
    'x-gb-cli': 'gb chat send',
    'x-gb-mcp': false,
    'x-gb-round-trips': "rows: 1 statement of the credential, the project, the reader's candidates, the conversation, its operation's turn and the "
        + "Space's deletion counter, the project's vocabulary summary in a 2nd where it moved, the search's, and 1 writing the turn under the "
        + 'counter held: 3 statements and 6 round trips with the view\'s summary kept; 1 call to the masker (turn.mask) and 1 to the vectors\' '
        + 'model. An answer or its reason the same, the first statement reading the thread\'s last messages too, and as a search\'s answer '
        + 'counts it, each completion 1 call to the masker. A turn that remembers writes itself and its facts in its one statement that writes, '
        + 'whatever their number, its masker\'s completion masking each fact, no call more; a turn whose gesture publishes a fact the '
        + 'same, its first statement reading that fact by its keys, turn.mask masking its copy, no call more. A turn its release answers '
        + 'keeps a step\'s facts before the release at no call more, its reply rendered again (reply.render) where one names a memory it '
        + 'replaces, whether it was bound being its write\'s; one whose release says it asks to keep anything that no step kept, 1 '
        + 'completion more (its masked direct prompt, offered the tool) and its reply rendered again (reply.render), as where the write\'s mark '
        + 'decides a fact\'s readers otherwise than its release sealed them; one that asks nothing, none. In clear 1 call '
        + 'more to the masker (reply.render). Asked again with its key, its first statement, the rows its reply showed read in it and the '
        + 'reader\'s view not, and 1 call to the masker (turn.fingerprint), no NER, vector or model: 1 statement and 2 round trips; in clear '
        + '1 statement more, what its first send read after its model read again, the levels and its audit line in it, and 1 call more '
        + '(reply.render)',
    'x-gb-next-step': 'Confirm in one call what its answer proposes forgotten (forgetFacts), and read the thread again with readMaskedHistory or readHistory.',
    'x-gb-errors': [
        'invalid_request', 'idempotency_key_required', 'malformed_idempotency_key', ...ENVELOPE_CODES, ...REQUEST_PROOF_CODES,
        'reply_key_required', 'reply_key_invalid', 'unbound_credential_edge_only', 'unauthorized', 'not_a_member',
        'operation_not_permitted', 'project_not_found', 'project_not_active', 'project_frozen', 'space_not_found', 'space_rekeying', 'stale_epoch',
        'conversation_not_found', 'content_too_long', 'masker_unavailable', 'unavailable', 'answer_unavailable', 'model_provider_refused',
        'idempotency_key_mismatch', 'idempotency_key_reused', 'memory_id_taken',
        'entity_collision', 'rate_limited', 'deadline_exceeded', 'end_user_mismatch', 'end_user_not_found', 'data_session_required',
        'unstorable_text', 'clear_refused', 'zone_invalid', 'message_deleted', 'answer_retired',
    ],
    'x-gb-session-use': 'data',
};

export const readMaskedHistory: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked',
    operationId: 'readMaskedHistory',
    tags: ['conversations'],
    summary: "A page of the conversation's history, masked, encrypted by the core for the body's reply key (gbcrep/1); in clear with the sealed POST .../history, "
        + 'which gb chat history reads with --clear or --consent clear, and typed in a shell a person opened (gb shell, gb --admin) and read in '
        + 'text at a terminal unless --consent masked.',
    description: 'A safe POST without an Idempotency-Key, the request proof covering limit and cursor (htu) and the body '
        + '{ replyKey } (bh). The page is the thread\'s messages after the cursor\'s, by their place, as many as the limit, each its place, '
        + 'its role, a turn\'s speaker, when it was written, its text masked as the thread keeps it, an answer\'s member and what its turn '
        + "remembered; a released answer is the thread's note alone, what it was answered sealed for its reader, which only the history in "
        + "clear opens. The conversation is its author's: another's is 404 conversation_not_found; a key reads it with its operation history, "
        + 'in either of its cones as its chat; a key naming an end user, in its write cone alone. '
        + 'The 200 is the encrypted reply of gbcrep/1 for that key, its plaintext MaskedMessagePage: whoever repeats a captured request '
        + 'receives a page it cannot open. No call to the masker.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('ConversationId'), param('RequestProof'), param('Limit'), param('Cursor'), param('EndUser')],
    requestBody: { required: true, content: json(ReplyKeyBody) },
    responses: {
        '200': {
            description: "A page, encrypted for the body's reply key (gbcrep/1).",
            headers: noStore(),
            content: json(EncryptedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: MaskedMessagePage, replyKey: { in: 'body', property: 'replyKey' } },
        },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'H6',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': 'gb chat history',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement of the credential, its project, the Spaces it reads, whether the conversation is the reader's own and "
        + 'its page: 1 statement and 2 round trips; no call to the masker; an ECDH and an AEAD in the core',
    'x-gb-next-step': 'Read on by nextCursor, and the values in clear with the sealed history (readHistory).',
    'x-gb-errors': [
        'invalid_request', ...REQUEST_PROOF_CODES, 'reply_key_invalid', 'unbound_credential_edge_only', 'unauthorized',
        'not_a_member', 'operation_not_permitted', 'project_not_found', 'project_not_active', 'space_not_found', 'conversation_not_found',
        'end_user_not_found', 'data_session_required', 'rate_limited', 'unavailable',
    ],
    'x-gb-session-use': 'data',
};

export const readHistory: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history',
    operationId: 'readHistory',
    tags: ['conversations'],
    summary: "A page of the conversation's history in clear, sealed: each message's values beside its tags, rendered by the masker for rpk (gbreply/1).",
    description: "The envelope's operation is history, its header naming the conversation (conv), its Space (csp, the path's and the envelope's "
        + 'one Space) and, where said, the page: lim, how many messages it holds at the most, 25 unless said, 100 at the most, and cur, a page\'s '
        + "nextCursor; its payload (HistoryPayload) holds none of it, the page being read before the masker opens it. The conversation is its "
        + "author's: another's is 404 conversation_not_found; a key reads it with its operation history, in either of its cones as its chat, a "
        + 'key naming an end user in its write cone alone; a key whose read cone alone holds the Space reads nothing of its thread in clear, '
        + "its turns' values not_held, its released answers presented masked. The page is the masked history's, its presentation beside it. "
        + 'In clear, it is rendered as a turn asked again is: what its messages name read again as its reader reads it '
        + "now, the levels again and its audit line; a turn's values by its own write, an answer's by the rows it rests on, its turn's write and "
        + 'the results its thread kept; a name only where a source its reader still reads holds it, else not_held; a released answer opened '
        + 'from what its thread kept where the levels still let out and release every family it showed, else its note alone. Asked masked, or '
        + 'where no family is let out, its page encrypted alone, no call to the masker.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('ConversationId'), param('EnvelopeProof'), param('EndUser')],
    requestBody: sealed(),
    responses: {
        '200': {
            description: 'The page, encrypted by the core for rpk (gbcrep/1); rendered in clear, the masker\'s rendering beside it (gbreply/1).',
            headers: noStore(),
            content: json(RenderedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: HistoryResult, replyKey: { in: 'envelope', member: 'rpk' }, rendered: 'gbreply/1' },
        },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'H6',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': true,
    'x-gb-sealed-payload': '#/components/schemas/HistoryPayload',
    'x-gb-proof': 'envelope',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': 'gb chat history --clear',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement of the credential, the project, the reader's candidates, and the conversation's page held to its author: "
        + 'masked, 1 statement and 2 round trips, no call to the masker; in clear 1 statement more, what its messages name read again, the '
        + 'levels and its audit line in it, and 1 call to the masker (reply.render): 2 statements and 4 round trips',
    'x-gb-next-step': 'Read on by nextCursor; delete a turn with deleteMessage, or the whole conversation with deleteConversation.',
    'x-gb-errors': [
        'invalid_request', ...ENVELOPE_CODES, ...REQUEST_PROOF_CODES, 'reply_key_required', 'reply_key_invalid', 'unbound_credential_edge_only',
        'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'project_not_active', 'space_not_found', 'conversation_not_found',
        'masker_unavailable', 'unavailable', 'deadline_exceeded', 'rate_limited', 'end_user_mismatch', 'end_user_not_found', 'data_session_required',
    ],
    'x-gb-session-use': 'data',
};

export const deleteConversation: Operation = {
    method: 'delete',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}',
    operationId: 'deleteConversation',
    tags: ['conversations'],
    summary: "A conversation deleted with its thread, the facts its turns remembered and every answer derived from them in any thread: its author's, "
        + 'or an administrator\'s of the project.',
    description: "Its author deletes it, or the project's owner or an administrator under a member's session: another reader finds none, 404 "
        + "conversation_not_found. One transaction: the Space's deletion counter moved first, so that a turn of the Space in flight writes nothing "
        + "and answers 503; the conversation and its facts' documents locked; its thread deleted with its turns' writes, its facts' documents "
        + 'with every row of theirs; retired, every answer, in any thread and any Space, whose completions were shown one of those writes or one '
        + "of those documents' versions, or that rests on a version of the catalog that goes with them or loses its texts, and every later answer "
        + "of its thread, a note saying that a source it rested on was deleted in its place; its facts' ids' rows taken with it, their ids of the "
        + "core's form, which no client's write names; the upkeep of what it touched asked. An administrator's deletion of another's conversation "
        + "writes its audit line. Once it committed, the masker's sessions of the workspace end.",
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('ConversationId'), param('RequestProof'), param('EndUser')],
    responses: {
        '204': { description: 'Deleted.' },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb chat delete',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement of the credential, its project, the Spaces it reads and the conversation, under no lock; then one transaction: "
        + "the counter, the conversation, its facts' documents locked and deleted as a set, then the walk's statement, which locks its thread's "
        + "rows with every answer derived from what it took as one set and deletes the conversation, its turns' writes retired, and the upkeep's "
        + "ask with its project's row, the day's batch of the identities born of them and the deletion counted where what it took held a key; "
        + 'once it committed, 1 statement settling its facts and 1 call to the masker',
    'x-gb-next-step': 'Start another with createConversation; an answer that rested on its facts is retired, so ask it again in a new turn (sendMessage).',
    'x-gb-errors': [
        'invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted',
        'project_not_found', 'project_not_active', 'space_not_found', 'conversation_not_found', 'end_user_not_found', 'data_session_required',
        'rate_limited', 'unavailable',
    ],
    'x-gb-session-use': 'data',
};

export const deleteMessage: Operation = {
    method: 'delete',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}',
    operationId: 'deleteMessage',
    tags: ['conversations'],
    summary: "A turn deleted with its answer, the facts it remembered, and every answer derived from them, its thread's later answers among them: "
        + "its conversation's author's, or an administrator's of the project.",
    description: "The turn its id names, the client's memory id its envelope named, as deleteConversation takes a conversation, in one "
        + "transaction, the Space's deletion counter moved first: its answer, its released answer and its sealed values go with its write; the "
        + 'facts it remembered with every row of theirs; every later answer of its thread, which read it among its last messages, and every answer '
        + "of another thread resting on what it took, each retired, a note in its place. A tombstone stays at its place: its id, its key's "
        + 'digest and its place alone, so that the turn asked again late under its key is answered gone, 410 message_deleted, and nothing is '
        + "written back. An id no turn of the conversation holds is 404 message_not_found.",
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('ConversationId'), param('MessageId'), param('RequestProof'), param('EndUser')],
    responses: {
        '204': { description: 'Deleted.' },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb chat delete --message <messageId>',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement of the credential, its project, the Spaces it reads and the conversation, under no lock; then one transaction: "
        + "the counter, the conversation, the turn, its facts' documents locked and deleted as a set, then the walk's statement, which locks the "
        + "turn's row and its answer's with every answer derived from what it took as one set and writes its tombstone and its answer's "
        + "deletion, its write retired, the upkeep's ask with its project's row, the day's batch and the deletion counted where what it took "
        + 'held a key; once it committed, 1 statement settling its facts and 1 call to the masker',
    'x-gb-next-step': 'Ask again in a new turn (sendMessage) what its retired answers said that still matters.',
    'x-gb-errors': [
        'invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted',
        'project_not_found', 'project_not_active', 'space_not_found', 'conversation_not_found', 'message_not_found', 'end_user_not_found',
        'data_session_required', 'rate_limited', 'unavailable',
    ],
    'x-gb-session-use': 'data',
};

export const forgetFacts: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget',
    operationId: 'forgetFacts',
    tags: ['conversations'],
    summary: "The memories a turn's answer proposed forgotten deleted, those its asker confirms in one call: each with every answer derived from it in any thread.",
    description: "Its asker's alone, the conversation's author: another reader finds none, 404 conversation_not_found. The ids are those its answer "
        + "proposed (TurnMemory.forget), as it named them, a row's copies each by its own id; one it did not propose is not_proposed, a document "
        + "of pages it proposed not_found, since only a memory is forgotten so, and no turn deletes a memory by itself. Each memory "
        + "proposed is deleted where its asker may forget it: its own, or any where she owns or administers the project, whose forgetting of "
        + "another's writes its audit line; else not_permitted. One transaction, the Space's deletion counter moved first where one may be "
        + "forgotten, so that a turn of the Space in flight writes nothing and answers 503: the memories deleted as one set, as documents are, "
        + "every answer whose completions were shown one, whose thread listed one, or that rests on a version of the catalog that goes with them "
        + "or loses its texts, retired, with every later answer of its thread, its proposing answer among them, which rested on every memory it "
        + "proposed: a later confirmation of that proposal, of the same ids or of others, answers 410 answer_retired. So a client confirms in one "
        + "call every id it means to forget, the others then forgotten only by asking again in a new turn. One that forgets nothing keeps no "
        + "counter moved and answers what it did not, each with why. Once it forgot one, the masker's sessions of the workspace end.",
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('SpaceId'), param('ConversationId'), param('MessageId'), param('RequestProof'), param('EndUser')],
    requestBody: { required: true, content: json(ForgettingAsked) },
    responses: {
        '200': { description: 'What it forgot, and what it did not.', content: json(Forgetting) },
        ...problems('400', '401', '403', '404', '410', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/4',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb chat forget',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement of the credential, its project, the Spaces it reads and the conversation, under no lock; then one transaction: "
        + "the counter where one may be forgotten, the memories proposed locked with their audit, then deleted as one set, as documents are, "
        + 'with one walk of the answers derived from them and one last statement of their fences, the project\'s rows and the upkeep; once it '
        + 'committed, 1 statement settling them and 1 call to the masker',
    'x-gb-next-step': 'To forget what it left, ask again in a new turn (sendMessage), whose answer proposes it anew; read the thread again with readMaskedHistory.',
    'x-gb-errors': [
        'invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted',
        'project_not_found', 'project_not_active', 'space_not_found', 'conversation_not_found', 'message_not_found', 'answer_retired', 'end_user_not_found',
        'data_session_required', 'rate_limited', 'unavailable',
    ],
    'x-gb-session-use': 'data',
};

// THE MASKED INGEST. Its scope is in headers (services/core/src/http/requestHeaders.ts), and its body is the ingest's contract
// (services/core/src/ingest/contract.ts), validated by its route once: the declaration names it, and holds no second copy of it.

const header = (name: string, required: boolean, description: string): Parameter => ({ name, in: 'header', required, description, schema: z.string() });

const PROJECT_HEADER = header('x-memory-project-id', true, 'The project.');

export const internalIngestMasked: Operation = {
    method: 'post',
    path: '/v1/ingest',
    operationId: 'internalIngestMasked',
    tags: ['internal'],
    summary: "The ingest's masked form: internal, the masker's alone, on its service identity (mTLS), with the edge's admission ticket.",
    description: 'What the masker produced from a clear text: the masked content, its anchors and its lookup pairs, the identities '
        + 'it proposes, its Tier 3 namespace, what it sealed and its fingerprint. No session: the ticket of the edge\'s admission '
        + '(internalEdgeAdmit) names the subject and the scope under the core\'s MAC, and no second verification of the credential is '
        + "made. The sealed path's second statement, this route's one: the claim, the namespace, the epoch and the job in one. No "
        + "Idempotency-Key: the operation's key travels as its SHA-256 alone, the ticket's, under which the route answers the first job while "
        + 'its row is kept, the request asked again.',
    security: [{ maskerService: [] }],
    parameters: [
        PROJECT_HEADER,
        header('x-memory-cluster-id', true, 'The one Space the write names; x-memory-cluster-ids is 400.'),
        header('GB-Admission-Ticket', true, "The edge's admission ticket, gbtk1, the core's MAC over the subject, the scope, the operation, the key's SHA-256, its end and the logout clock its admission read: none, forged, past its end or another request's, 401 channel_refused; a kill of its subject since its admission, its order below the subject's logout epoch, 401 unauthorized."),
    ],
    requestBody: {
        required: true,
        content: json(annotate(z.looseObject({}), { description: "The ingest's masked contract, which the route validates (services/core/src/ingest/contract.ts)." })),
    },
    responses: {
        '202': accepted('Enqueued, or the same operation asked again.', "The job's state on the core's public plane, "
            + "/v1/projects/{projectId}/jobs/{jobId}: a reference resolved against the core's public origin, not the internal "
            + "listener's, which serves no job's state."),
        ...problems('400', '401', '404', '409', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'internal',
    'x-gb-unit': 'H3',
    'x-gb-stability': 'internal',
    'x-gb-credential': 'service',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-masked-input': true,
    'x-gb-idempotency': 'none',
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips, behind the subject\'s lock, shared, and its logout epoch\'s row FOR SHARE: the admission\'s is the edge\'s first (internalEdgeAdmit)',
    'x-gb-next-step': "The masker answers the edge's caller with the 202, whose job its caller follows (edgeGetJob).",
    'x-gb-errors': [
        'invalid_request', 'channel_refused', 'unauthorized',
        'space_not_found', 'stale_epoch', 'entity_collision', 'version_open', 'document_deleted', 'memory_id_taken', 'memory_id_reserved', 'zone_invalid',
        'idempotency_key_reused', 'replaces_not_a_memory', 'replaces_itself', 'replaces_version_moved', 'unavailable',
    ],
};
