// The parameters the operations share, each a component an operation names by its `$ref`. A path parameter's schema is
// its grammar, and the boundary holds the path to it before any statement (services/core/src/http/server.ts); a query
// parameter's, what the boundary admits; a header's says what the route reads, where the route that reads it holds the
// rule -- the operation's key's grammar is the one copy the ingest's route reads (IDEMPOTENCY_KEY).

import { END_USER_FORMAT } from '../../kernel-authorization/src/index.ts';
import { CLIENT_MEMORY_ID, DOCUMENT_PAGE, IDEMPOTENCY_KEY, JOB_FIELDS_MAX_CHARACTERS, PAGE_CURSOR_MOST, PAGE_MOST, PAGE_UNSAID } from '../../masker-wire/src/index.ts';
import { DOCUMENT_ID } from '../../masker-wire/src/completion.ts';
import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../seal/src/formats.ts';
import { z, annotate } from './zod.ts';
import { APP_ID, CLOSING_GRANT_ID, CONVERSATION_ID, ERASURE_ID, JOB_ID, KEY_ID, PERSON_REQUEST_ID, TYPE_ID } from './schemas/common.ts';
import type { Parameter, Reference } from './model.ts';

// The operation's key's grammar is the channel's (packages/masker-wire, IDEMPOTENCY_KEY), the one copy the core's routes and the edge read.
export { IDEMPOTENCY_KEY };

/** The names `fields` selects among: a list of names, comma separated. */
export const FIELDS_LIST = /^[A-Za-z][A-Za-z0-9]*(,[A-Za-z][A-Za-z0-9]*)*$/;

const pathId = (name: string, grammar: RegExp): Parameter => ({ name, in: 'path', required: true, schema: z.string().regex(grammar) });

export const PARAMETERS = {
    // A project's id and a Space's in the form the server mints them (packages/seal, MINTED_PROJECT_ID and MINTED_SPACE_ID): a path
    // that names one in another form names none that can be, and is refused before any statement.
    ProjectId: pathId('projectId', MINTED_PROJECT_ID),
    SpaceId: pathId('spaceId', MINTED_SPACE_ID),
    JobId: pathId('jobId', JOB_ID),
    KeyId: pathId('keyId', KEY_ID),
    AppId: pathId('appId', APP_ID),
    DocumentId: pathId('documentId', DOCUMENT_ID),
    ConversationId: pathId('conversationId', CONVERSATION_ID),
    // A turn's own id, the client's memory id its envelope named (packages/masker-wire, CLIENT_MEMORY_ID).
    MessageId: pathId('messageId', CLIENT_MEMORY_ID),
    EndUserId: pathId('endUserId', END_USER_FORMAT),
    ErasureId: pathId('erasureId', ERASURE_ID),
    PersonRequestId: pathId('requestId', PERSON_REQUEST_ID),
    ClosingGrantId: pathId('grantId', CLOSING_GRANT_ID),
    TypeId: pathId('typeId', TYPE_ID),
    IdempotencyKey: {
        name: 'Idempotency-Key',
        in: 'header',
        required: true,
        description: "The operation's key, reused when the request is asked again: a lowercase UUIDv4, as the clients mint it, bare "
            + "or as a structured field's string. An operation of the actor that calls: the subject, or a key's lineage.",
        schema: z.string().regex(IDEMPOTENCY_KEY),
    },
    EnvelopeProof: {
        name: 'GB-Envelope-Proof',
        in: 'header',
        required: true,
        description: "With a bound credential, on every sealed route: the client key's detached ES256 JWS over the "
            + "envelope's bytes (typ gbenv-proof+jws). Its protected header carries htu, the request's public origin and "
            + 'path, which the core compares with its own configured origin, never with Host or X-Forwarded-*; and eu, '
            + 'the SHA-256 of GB-End-User, exactly when that header is sent. Never at the edge.',
        schema: z.string(),
    },
    RequestProof: {
        name: 'GB-Request-Proof',
        in: 'header',
        required: true,
        description: "With a bound credential, on every route of the core without an envelope: the client key's ES256 JWS, "
            + 'its public jwk in the protected header (typ gbreq-proof+jws), over the canonical JSON { htm, htu, iat, ath, '
            + 'bh, hh }: htu the whole URL as sent, its query included; iat within 60 s; ath the bearer\'s SHA-256; bh the '
            + "body's; hh the canonical list of the headers of the effect (Idempotency-Key, If-Match, GB-End-User). The "
            + 'core verifies it before any statement. A profile of ours, not DPoP: the same request repeated within the '
            + 'window is accepted. Never at the edge.',
        schema: z.string(),
    },
    EndUser: {
        name: 'GB-End-User',
        in: 'header',
        required: false,
        description: "With an API key alone: an end user of the key's app, the id the server minted for her (POST "
            + "/v1/projects/{projectId}/end-users), eu_ and 24 lowercase hex, and no other text: the request's first statement finds her "
            + "row, of the key's app, and an id no row of it holds is 404 end_user_not_found. The backend that holds the key keeps which "
            + "of its users each id is, and its key never goes into a browser its end users are served. Never beside GB-Document-Page: a "
            + "document is its app's, 400 invalid_request (end_user_with_a_page) before any statement.",
        schema: z.string().regex(END_USER_FORMAT),
    },
    DocumentPage: {
        name: 'GB-Document-Page',
        in: 'header',
        required: false,
        description: "On a document's page, the sealed ingest's: <sourceDoc>/<pageNumber>, and /<version> on a page of a version sent "
            + "whole, as the envelope's provenance names them (its page's number at most 2147483647). The core masks the page in its "
            + "document's session, with the names its earlier pages proposed; a provenance that names another page is refused, 400 "
            + 'invalid_request (page_mismatch), nothing written; beside GB-End-User, 400 invalid_request (end_user_with_a_page) before any '
            + 'statement. Without it, the page is masked alone.',
        schema: z.string().regex(DOCUMENT_PAGE),
    },
    // No grammar: any other value is as none, and nothing is refused for it.
    PagesFollow: {
        name: 'GB-Pages-Follow',
        in: 'header',
        required: false,
        description: "On a document's page sent alone, the sealed ingest's: true, where whoever sends it goes on with other pages of the document. The brief "
            + "of the page's version is then begun five minutes after its first stage, in place of at once, and ends unwritten where the next page's version "
            + 'takes its place before: pages sent one after another have one brief, asked for after the last, which says nothing. A hint about when, and no '
            + "more: any other value is as none, and nothing is refused for it. The SDKs' ingestDocument and the CLI send it with each page but the last.",
        schema: z.string(),
    },
    Replaces: {
        name: 'GB-Replaces',
        in: 'header',
        required: false,
        description: "On a memory's write that replaces another, the sealed ingest's: the document its payload's replaces names, so that the "
            + "core reads, before the masking, the Spaces its writer may read, where the memory replaced is read. A payload that names "
            + 'another, or none, and a payload that names one without it, are refused, 400 invalid_request (replaces_mismatch), nothing '
            + 'written. The SDKs send it from the payload.',
        schema: z.string().regex(DOCUMENT_ID),
    },
    DryRun: {
        name: 'dryRun',
        in: 'query',
        required: false,
        description: "On the unsealed creations alone (keys, apps): validated, authenticated and authorized, and nothing written; a key's app and Spaces "
            + 'read as its issue reads them, and refused so.',
        schema: annotate(z.boolean(), { default: false }),
    },
    Limit: {
        name: 'limit',
        in: 'query',
        required: false,
        description: `How many items the page holds at the most, from the cursor's on: ${PAGE_UNSAID} unless given, ${PAGE_MOST} at the most.`,
        schema: annotate(z.number().int().min(1).max(PAGE_MOST), { default: PAGE_UNSAID }),
    },
    Cursor: {
        name: 'cursor',
        in: 'query',
        required: false,
        description: "Opaque: a page's nextCursor, never one a client builds.",
        schema: z.string().max(PAGE_CURSOR_MOST),
    },
    Fields: {
        name: 'fields',
        in: 'query',
        required: false,
        description: 'The fields to answer, among those the operation declares (x-gb-fields), comma separated; without it, all but those answered where they are named alone (x-gb-fields-asked).',
        schema: z.string().max(JOB_FIELDS_MAX_CHARACTERS).regex(FIELDS_LIST),
    },
} as const satisfies Record<string, Parameter>;

export type ParameterName = keyof typeof PARAMETERS;

/** An operation's $ref to a shared parameter. */
export function param(name: ParameterName): Reference {
    return { $ref: `#/components/parameters/${name}` };
}
