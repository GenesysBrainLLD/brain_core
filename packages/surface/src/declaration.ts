// THE SURFACE, DECLARED ONCE. Every operation of GenesysBrain's API, its plane, its credential and its proof, its
// idempotency, its schemas, the codes it refuses with, its CLI command and its MCP tool: the one source the documents of
// the three planes, the CLI's and MCP's views, the document the core serves and the boundary's routes come from
// (emission.ts, served.ts, services/core/src/http/server.ts), held by ./tools/check-surface as ./tools/check-ddl holds the
// DDL to the schema.
// THE ARRIVAL, AND WHAT IS BUILT. The declaration describes the surface the units are building towards: an operation
// whose unit is not built yet is `planned`, declared so that the gate holds its contract now, and never served; a
// requirement a later unit brings to an operation built already names its unit (x-gb-since). `built` lists the units
// built: the document the core serves, and the routes its boundary serves, are the declaration projected on them. A
// unit that lands adds itself here, and its operations stop being planned.

import type { Declaration, Headers, Operation } from './model.ts';
import { z, components } from './zod.ts';
import { PARAMETERS } from './parameters.ts';
import { MCP_REVISION, MCP_REVISIONS } from './mcp.ts';
import { BOUNDARY_CODES, EDGE_CODES, PROFILE_ADD } from './problems.ts';
import { RELEASE } from './release.ts';
import * as changes from './schemas/changes.ts';
import * as common from './schemas/common.ts';
import * as content from './schemas/content.ts';
import * as endUsers from './schemas/endUsers.ts';
import * as erasures from './schemas/erasures.ts';
import * as identities from './schemas/identities.ts';
import * as jobs from './schemas/jobs.ts';
import * as keys from './schemas/keys.ts';
import * as oauthSchemas from './schemas/oauth.ts';
import * as personRequests from './schemas/personRequests.ts';
import * as projects from './schemas/projects.ts';
import * as typeSchemas from './schemas/types.ts';
import * as sessions from './schemas/sessions.ts';
import { RowWriting, TOOL_PAYLOADS, ToolResult } from './schemas/tools.ts';
import {
    addAdministrator, addMember, adoptKey, confirmErasure, createApp, createClosingGrant, createKey, deleteApp, deleteClosingGrant, deleteDocument, deleteProject,
    deleteSpace, edgeListIdentities, getApp, getErasure, getErasureRecipients, getKey, getMaskerCertificates, getPolicy, linkIdentities, listAdministrators, listApps, listClosingGrants,
    listErasures, listIdentities, listKeys, listMembers, proposeErasure, putPolicy, removeAdministrator, removeMember, revokeKey, removeUnmerge, revokeKeysHeldBy,
    unmergeIdentities, updateApp, updateProject, vetoIdentities,
} from './operations/administration.ts';
import {
    createConversation, deleteConversation, deleteMessage, edgeIngestMemory, forgetFacts, edgeSearch, ingestMemory, internalIngestMasked, readHistory, readMaskedHistory, search, sendMessage,
} from './operations/content.ts';
import {
    internalEdgeAdmit, internalEdgeAdmitSearch, internalEdgeCredential, internalEdgeGetJob, internalEdgeListIdentities, internalEdgeListSpaces, internalEdgeSearch,
} from './operations/channel.ts';
import { readChanges } from './operations/changes.ts';
import { createEndUser, deleteEndUser } from './operations/endUsers.ts';
import { askErasure, askVeto, closePersonRequest, getPersonRequest, listPersonRequests } from './operations/personRequests.ts';
import { edgeGetJob, getEdgeSurface, getJob, getSurface } from './operations/jobs.ts';
import { getAuthorizationServerMetadata, getProtectedResourceMetadata, oauthAuthorize, oauthCallback, oauthConsent, oauthToken } from './operations/oauth.ts';
import { createProject, createSpace, edgeListSpaces, listSpaces } from './operations/projects.ts';
import { createEdgeToken, createSession, deleteCurrentSession, getCurrentCredential, listProjects, rotateClientKey } from './operations/sessions.ts';
import { TOOL_MCP_TOOLS, TOOL_OPERATIONS } from './operations/tools.ts';
import { closeType, declareType, listTypes } from './operations/types.ts';

/** The components the schemas' modules export, each under the id it is registered with. */
function schemasOf(...modules: ReadonlyArray<Record<string, unknown>>): Declaration['components']['schemas'] {
    const out: Record<string, z.ZodType> = {};
    for (const module of modules) {
        for (const value of Object.values(module)) {
            if (value instanceof z.ZodType && components.has(value)) out[components.get(value)?.id as string] = value;
        }
    }
    return out;
}

/**
 * How long the local MCP keeps a call's minted key and memory id: a host gives a call up past its own timeout, a minute in the common SDKs,
 * and its model asks again within its turn, so five minutes find the job of a retry whose answer was lost; two writes meant alike merge
 * within them alone, and the core keeps the key's job a day, longer.
 */
export const LOCAL_MCP_KEEPS_SECONDS = 300;

/**
 * What an MCP's ingest tool writes where its call says none (packages/masker-wire, MCP_WRITING): each server's words for the two inputs, the
 * local server's under the credential its manifest names, which a key alone may not declare a person under.
 */
const MCP_WRITING_SAID = {
    speaker: 'Who spoke the text: agent, the default here, the agent that calls this tool, or person, a person\'s own words relayed. The row says it, as '
        + 'declared, to every reader.',
    source: 'What the text is: said, the default here, a statement, or document, a text uploaded.',
};
const LOCAL_WRITING_SAID = {
    ...MCP_WRITING_SAID,
    speaker: `${MCP_WRITING_SAID.speaker} person is refused under a key alone, which writes as its app's agent: 400 invalid_request at /speaker `
        + '(speaker_undeclarable), which says the next step.',
};

/** The header every answer carries, whatever its operation and its status: its request's id. */
const REQUEST_NAMED: Headers = { 'GB-Request-Id': { $ref: '#/components/headers/RequestId' } };
/** An operation with that header on each answer it declares itself; a common one's is declared with it. */
const requestNamed = (operation: Operation): Operation => ({
    ...operation,
    responses: Object.fromEntries(Object.entries(operation.responses).map(([status, answer]) => [status, '$ref' in answer ? answer : { ...answer, headers: { ...REQUEST_NAMED, ...answer.headers } }])),
});

export const SURFACE: Declaration = {
    format: 'gb-surface/1',
    openapi: '3.1.2',
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: {
        title: 'GenesysBrain API',
        version: RELEASE,
        summary: "GenesysBrain's surface: the declaration the documents of its three planes, and the CLI's and MCP's views, are emitted from.",
        description: 'Each operation declares its plane (x-gb-plane): core, https://api.{domain}, the bound credentials with the '
            + 'request proof or the sealed envelope; edge, https://edge.{domain}, the edge in the masker, the unbound '
            + 'credential alone, JSON bodies in clear on TLS and the consent, no proof and no envelope; or internal, the '
            + "routes that take content already masked and the edge's channel, off the public listener.",
    },
    built: ['today', '4-bis/0', '4-bis/0b', 'H3', '4-bis/1', '4-bis/2', '4-bis/4', 'H6', 'IR-2', 'IR-3', 'IR-4', 'people', 'mcp', 'classes', 'erasure', 'end-user', 'policy',
        'deletions', 'closing', 'feed', 'types'],
    planes: {
        core: {
            document: 'openapi-core.json',
            public: true,
            securitySchemes: ['session', 'apiKey'],
            server: { url: 'https://api.{domain}', description: 'The core: the sealed routes and the ones without content.', variables: { domain: { default: 'example.invalid' } } },
            description: "The core's document: the operations with the bound credentials (session gbs_, apiKey gbk_), each with "
                + 'the request proof (GB-Request-Proof) or the sealed envelope (application/jose with GB-Envelope-Proof), and '
                + 'the ones without a credential (the exchange, the certificates, the hosted MCP\'s authorization server).',
        },
        edge: {
            document: 'openapi-edge.json',
            public: true,
            securitySchemes: ['edgeToken'],
            server: { url: 'https://edge.{domain}', description: 'The edge in the masker: who does not seal, and the hosted MCP. TLS ends in the masker.', variables: { domain: { default: 'example.invalid' } } },
            description: "The edge's document: the REST forms of who does not seal, with the unbound credential alone (edgeToken, "
                + 'gbe_ with the audience edge-rest), JSON bodies in clear on TLS and the consent field; no proof, no envelope; '
                + "and the hosted MCP's Protected Resource Metadata. The MCP endpoint itself is in mcp.json.",
        },
        internal: {
            document: 'openapi-internal.json',
            public: false,
            securitySchemes: ['session', 'maskerService'],
            server: { url: '/', description: "No public server: the core's internal listener, never reached from the public one." },
            description: 'The internal document: the routes that take content already masked (x-gb-masked-input), the masked ingest '
                + "and the edge's search, and the rest of the edge's channel, off the public listener, each on the masker's service identity alone. "
                + 'For the gate and the index: never served.',
        },
    },
    'x-gb-conventions': {
        errors: 'application/problem+json (RFC 9457), with code, action, retryable and nextStep (packages/surface/src/problems.ts). On '
            + "the core's planes the codes its boundary answers on any operation, before the route or around it, are one "
            + "common response, BoundaryProblem (its x-gb-errors), at each operation's default, beside the operation's own "
            + "codes by status; on the edge's plane, the masker's boundary's, one response of their own, EdgeProblem, the same way.",
        pagination: '?limit (1-100, 25 by default) and an opaque ?cursor; the answer { data, nextCursor }.',
        fields: "?fields=a,b on the reads that declare it (x-gb-fields, on the schema x-gb-fields-of names); x-gb-fields-always "
            + 'always there, exactly the required ones of that schema; x-gb-fields-asked only where fields names them, never by an answer '
            + 'nobody asked them of; without fields, all the others; x-gb-never-fields never.',
        idempotency: 'An Idempotency-Key required on every POST with an effect that lasts (x-gb-idempotency required, '
            + 'otherwise none); its window published by each operation, structured: x-gb-idempotency-window { basis, '
            + "seconds }, job_finished a job's end plus seconds and until the sweep, row_lifetime the row's life plus seconds.",
        proofs: 'On the core a bound credential (gbs_, gbk_) holds only with its proof (x-gb-proof): GB-Envelope-Proof on the '
            + 'sealed routes, GB-Request-Proof on the others, the two proofs in the body for the rotation of the client key '
            + '(body-c9); at the edge no proof and no envelope. A profile of ours, not DPoP: a GET of metadata repeated '
            + 'within the window is accepted.',
        versioning: '/v1 in the path. A stable operation is kept for the whole of v1, and changes by additions alone, but for what the fix of a '
            + 'vulnerability has to break: a later release may answer a member, a value or a form this document does not name, which a client '
            + 'ignores, one generated from it told to. Its withdrawal is told before, with Deprecation (RFC 9745) and Sunset (RFC 8594). A '
            + 'preview operation may change, or go, in a minor release.',
        planes: 'x-gb-plane core | edge | internal: one document a plane, with the plane\'s servers on its root and on every operation.',
        secrets: "x-gb-secret: true on the property of an answer that carries a secret, shown once, with Cache-Control: no-store; "
            + 'the CLI never prints it: x-gb-cli-output declares its projection, the metadata and the store (keychain, or '
            + 'file-0600 with --out <path>). The edge token of a session is delivered encrypted alone (gbcrep/1).',
        replies: 'gbcrep/1, the reply the core encrypts: a compact JWE (RFC 7516), alg ECDH-ES, enc A256GCM, the encrypted key '
            + 'empty, for the ephemeral public P-256 reply key the request carries where its proof covers it (the body, or '
            + "rpk of the envelope); the response declares it with x-gb-reply { profile, plaintext, replyKey }, the CLI's and "
            + "the MCP tools' views on the plaintext.",
        nextSteps: "x-gb-next-step on every operation: what its caller does where it gives no more, one sentence naming operations by their "
            + "operationId, which its help says at every door -- its CLI command's, gb describe, its MCP tool's description, an SDK's table. A "
            + "refusal says its cause's, its code's (packages/surface/src/problems.ts), never its operation's: every problem carries it, nextStep, "
            + "the same text as the clients' tables.",
    },
    tags: [
        { name: 'sessions' }, { name: 'credentials' }, { name: 'projects' }, { name: 'jobs' }, { name: 'memories' }, { name: 'documents' },
        { name: 'search' }, { name: 'people' }, { name: 'identities' }, { name: 'erasures' }, { name: 'end-users' }, { name: 'person-requests' }, { name: 'keys' }, { name: 'apps' },
        { name: 'closing-grants' }, { name: 'policy' },
        { name: 'masker' },
        { name: 'conversations' }, { name: 'changes' }, { name: 'surface' }, { name: 'internal' }, { name: 'oauth' }, { name: 'mcp' }, { name: 'tools' },
    ],
    components: {
        securitySchemes: {
            session: { type: 'http', scheme: 'bearer', bearerFormat: "gbs_ and 43 base64url: a session, bound to a client key" },
            apiKey: { type: 'http', scheme: 'bearer', bearerFormat: 'gbk_ and 43 base64url: an API key bound to a client key; never at the edge' },
            edgeToken: { type: 'http', scheme: 'bearer', bearerFormat: "gbe_ and 43 base64url: unbound, 15 minutes provisional, the edge's alone" },
            maskerService: { type: 'mutualTLS', description: "The masker's service identity, its client certificate on the internal channel: no client's." },
        },
        parameters: PARAMETERS,
        headers: {
            RequestId: {
                description: 'The id of this HTTP request, on every answer: what its caller reports a refusal by, and whoever runs the installation finds its line '
                    + "in the log by (deploy/README.md, section 7). Of the form of the id a person's request has (askErasure, askVeto: requestId in their answers), and never one.",
                schema: z.string().regex(common.REQUEST_ID),
            },
        },
        responses: {
            Problem: {
                description: 'A refusal: application/problem+json (RFC 9457).',
                headers: {
                    ...REQUEST_NAMED,
                    'Retry-After': {
                        description: 'With a refusal whose nextStep names it, as 429 rate_limited, 409 space_rekeying and a 503 to be asked again: the seconds to wait before the same '
                            + 'request is asked again (RFC 9110, 10.2.3). Provisional, to the final benchmark.',
                        schema: z.number().int().min(0),
                    },
                },
                content: { 'application/problem+json': { schema: common.Problem } },
            },
            // The boundary's common response, its codes the problem table's list itself: never typed again. The core's
            // boundary alone: the edge is the masker's, whose common errors are EdgeProblem's below.
            BoundaryProblem: {
                description: "What the core's boundary answers on any of its operations, before the operation's route or around it: "
                    + "a path or a method no route has, an expectation it does not meet, a path's or a query's parameter outside "
                    + 'its grammar, a body it does not read, a deadline passed, a failure of its own. application/problem+json, '
                    + "its code one of x-gb-errors, the problem table's codes of the boundary. Every operation of the core and "
                    + 'internal planes names it by a $ref at its default, beside its own codes (its x-gb-errors) '
                    + "at its own statuses, whose responses hold a boundary's code of the same status as well. An edge "
                    + "operation does not: the edge is the masker's boundary, whose common errors are the edge's common response, EdgeProblem.",
                // The headers a client reads of a refusal of the boundary's, its request's id and Retry-After those the SDKs read: the
                // seconds the deadline's has it wait, the final benchmark's.
                headers: {
                    ...REQUEST_NAMED,
                    Allow: {
                        description: "With 405 method_not_allowed: the methods the path's route takes (RFC 9110, 10.2.1), a GET's with HEAD, and OPTIONS.",
                        schema: z.string(),
                    },
                    'Retry-After': {
                        description: "With 503 deadline_exceeded: the seconds to wait before the same request is asked again (RFC 9110, 10.2.3). Provisional, to the final benchmark.",
                        schema: z.number().int().min(0),
                    },
                },
                content: { 'application/problem+json': { schema: common.Problem } },
                'x-gb-errors': [...BOUNDARY_CODES],
            },
            // The edge's common response, its codes the problem table's list itself: what the masker's boundary answers on any
            // operation of the edge's plane (services/masker/src/edge/), the core's boundary's own never there.
            EdgeProblem: {
                description: "What the edge's boundary, the masker's, answers on any of the edge's operations, before the operation's route or "
                    + 'around it: a path or a method no route has, an expectation it does not meet, two Host or two Authorization fields or a '
                    + "parameter outside its grammar, a body it does not read, a limit per address or in all, the edge or the core it asks "
                    + 'unavailable, a deadline passed, a failure of its own. application/problem+json, its code one of x-gb-errors, the problem '
                    + "table's codes of the edge. Every operation of the edge's plane names it by a $ref at its default, beside its own codes.",
                headers: {
                    ...REQUEST_NAMED,
                    Allow: {
                        description: "With 405 method_not_allowed: the methods the path's route takes (RFC 9110, 10.2.1).",
                        schema: z.string(),
                    },
                    'Retry-After': {
                        description: 'With 429 rate_limited and 503: the seconds to wait before the same request is asked again (RFC 9110, 10.2.3). Provisional, to the final benchmark.',
                        schema: z.number().int().min(0),
                    },
                },
                content: { 'application/problem+json': { schema: common.Problem } },
                'x-gb-errors': [...EDGE_CODES],
            },
        },
        schemas: schemasOf(common, sessions, projects, identities, erasures, endUsers, personRequests, jobs, content, changes, keys, typeSchemas, oauthSchemas, { ...TOOL_PAYLOADS, ToolResult, RowWriting }),
    },
    operations: [
        getSurface, createSession, deleteCurrentSession, rotateClientKey, createEdgeToken, getCurrentCredential, listProjects, createProject,
        createSpace, updateProject, listAdministrators, addAdministrator, removeAdministrator, listMembers, addMember, removeMember,
        linkIdentities, vetoIdentities, unmergeIdentities, removeUnmerge, listIdentities, proposeErasure, confirmErasure, listErasures, getErasure, getErasureRecipients, createEndUser, deleteEndUser, askErasure, askVeto,
        getPersonRequest, listPersonRequests, closePersonRequest,
        getJob, ingestMemory, search, listKeys, createKey, getKey, revokeKey, listApps, createApp, getApp, updateApp, deleteApp, listClosingGrants, createClosingGrant,
        deleteClosingGrant, listTypes, declareType, closeType, deleteDocument,
        deleteSpace, deleteProject,
        getPolicy, putPolicy, getMaskerCertificates, createConversation, sendMessage, readMaskedHistory, readChanges, internalIngestMasked,
        getAuthorizationServerMetadata, oauthAuthorize, oauthCallback, oauthConsent, oauthToken, readHistory, deleteConversation, deleteMessage, forgetFacts, adoptKey,
        revokeKeysHeldBy, edgeIngestMemory, edgeGetJob, edgeSearch, getProtectedResourceMetadata, getEdgeSurface, internalEdgeAdmit, internalEdgeGetJob,
        internalEdgeCredential, internalEdgeAdmitSearch, internalEdgeSearch, listSpaces, edgeListSpaces, internalEdgeListSpaces, edgeListIdentities,
        internalEdgeListIdentities, ...TOOL_OPERATIONS,
    ].map(requestNamed),
    cli: {
        description: "The gb CLI: JSON by default, data on stdout and diagnostics on stderr; each command an operation's "
            + '(x-gb-cli), but the local commands, a closed set. A local command calls no operation, but gb --admin, which opens '
            + "the administrator's session with the exchange (calls createSession, use admin) and keeps it in the keychain, or in the memory "
            + "store alone. An operation whose answer carries a secret declares its projected output (x-gb-cli-output). An "
            + "encrypted reply the CLI opens with the ephemeral private key it holds in memory: its view is on the plaintext.",
        stores: {
            keychain: "The system's keychain: Keychain on macOS, Secret Service on Linux. On any other system there is none, and a credential goes to a file.",
            'file-0600': 'A file at 0600, created from nothing (O_CREAT, O_EXCL, O_NOFOLLOW), never overwritten, at the explicit destination of --out <path>.',
            memory: "The memory of gb --admin's process alone, where no keychain keeps the administrator's session, or --no-keep or the profile asks for none: the session and its key, never on disk nor in the keychain; they end with the process, which closes the session.",
        },
        localCommands: [
            {
                command: 'gb init',
                usage: 'gb init --project <projectId> [--app <appId>] [--space <spaceId>]... [--spaces <spaceId>,...] [--force]',
                description: "Writes genesysbrain.json: the project, the app and the Spaces, each held to its id's form, the Spaces each "
                    + 'once and 50 at most, and the profile with its endpoint; no secret. One there is written over with --force alone.',
                nextStep: "Run the commands in this folder: they take its project, its app and its Spaces from the manifest where a line names none, as "
                    + 'gb mcp serve does. A deletion names what it deletes; and a line that takes something away from a Space, or gives or takes a '
                    + "person's access to it, names the Space (--space) where the manifest names several.",
            },
            {
                command: 'gb profile add',
                usage: `${PROFILE_ADD} [--keychain <file>] [--connect <origin>] [--no-keep] [--default] [--force]`,
                description: "A profile of the user's, its endpoint among it, with a gesture of the user's own. One of the same name is "
                    + 'written over with --force alone; the same one added again is taken. With --no-keep, no gb --admin under it keeps the '
                    + "administrator's session in the keychain, nor takes one up from it.",
                nextStep: "Sign in with gb auth login, then write the working folder's manifest with gb init --project <projectId>.",
            },
            {
                command: 'gb mcp serve',
                usage: 'gb mcp serve',
                description: `The local MCP server on stdio, for a host of MCP ${MCP_REVISION} or of an older revision, from ${MCP_REVISIONS.at(-1)} on: its tools are in mcp.json.`,
                nextStep: 'Configure the MCP host to run it in the working folder: tools/list gives each tool the credential may call, and the arguments it takes.',
            },
            {
                command: 'gb --admin',
                usage: 'gb --admin [<command>]',
                description: "Runs the command that follows, or a shell of commands, under the administrator's session: the one the system's keychain "
                    + "keeps for the profile, or a new one, an exchange with use admin from the provider's flow and a key of its own, kept there for "
                    + 'the 15 minutes the core gives it, which nothing extends. Where no keychain keeps it, or with --no-keep, on its line or in the profile, which takes none up '
                    + "either, the session is in the process's memory alone, closed at its end. gb auth status says one is kept, and gb --admin auth "
                    + 'logout ends it. A command whose view says session admin runs here alone: elsewhere the '
                    + "CLI refuses it before the call, admin_session_required. A command of the data plane, a key's or the data "
                    + "session's alone, takes no session of the administrator: it runs as without --admin, and opens none.",
                nextStep: 'Name the administration command after it, gb --admin <command>, or give its shell one command a line; gb --admin auth logout '
                    + 'ends the session the keychain keeps before its time.',
                calls: 'createSession',
                use: 'admin',
                store: { kinds: ['keychain', 'memory'], default: 'keychain' },
            },
            {
                command: 'gb shell',
                usage: 'gb shell',
                description: "Opens a person's shell of the data plane: one command a line of its stdin, each run as its line arrives with the "
                    + "credential the command takes and no session of the administrator, whose commands it refuses as anywhere outside gb --admin. "
                    + 'A command typed in it, or in the shell of gb --admin, and read in text at a terminal (gb --format text shell, its stdout a '
                    + 'terminal) asks the clear of a reply the masker renders where its line gives no consent, and --consent masked keeps it masked; '
                    + 'a command run alone, at a terminal or not, asks the clear with --consent clear alone.',
                nextStep: 'Give it one command a line, as gb takes it after gb and with no global flag; the shell ends with its input.',
            },
        ],
    },
    mcp: {
        protocolVersion: MCP_REVISIONS,
        servers: {
            local: {
                plane: 'core',
                transport: 'stdio',
                command: 'gb mcp serve',
                description: 'The local MCP server is the CLI: it seals with packages/client, its credentials from the environment or the keychain; stdout MCP alone, its logs on stderr. '
                    + 'Its list holds the tools its credential may call: a key\'s by what the core says of it, asked once a list; every one where no key calls, or where the core does not say.',
                minting: {
                    keepsSeconds: LOCAL_MCP_KEEPS_SECONDS,
                    description: `The server mints the operation's key, and a write's memory id, never the model, and keeps them for the call's arguments `
                        + `${LOCAL_MCP_KEEPS_SECONDS} seconds, in its process alone: the same call asked again within them of a server that goes on running, its answer `
                        + 'lost, is the same operation; other arguments, past them, or once the server is started again, another. An argument left out is its default.',
                    // An input whose operation's own words name the key the server holds, said as the server reads it.
                    inputs: {
                        ...LOCAL_WRITING_SAID,
                        publishToSpace: "true publishes the family to its Space: the members the Space's read gate admits read its rows beside its writer, where "
                            + "without it a key's rows stay in its app's namespace, and a subject's in its own. false is the same as none. The call with the other "
                            + 'choice is another write, a key and a memory id of its own. Refused, 400 invalid_request (publication_unrepresentable), where no '
                            + 'publication the read rule reads can name the writer: a key that names an end user (GB-End-User).',
                    },
                },
                // What a call names none of, the working folder's manifest gives (genesysbrain.json), as the CLI's commands take it.
                manifest: {
                    projectId: "The project. Where the call names none, the working folder's manifest's (genesysbrain.json), as the CLI takes it.",
                    spaceId: "The Space. Where the call names none, the first of the working folder's manifest's Spaces (genesysbrain.json).",
                    spaces: "The Spaces read, the envelope's own first. Where the call names none, the working folder's manifest's (genesysbrain.json).",
                },
            },
            hosted: {
                plane: 'edge',
                transport: 'streamable-http',
                url: 'https://edge.{domain}/mcp',
                description: "The hosted MCP server, in the masker's process: every tools/call takes the edge's form of its operation, with a gbe_ of the audience edge-mcp the core's authorization server mints. "
                    + 'It keeps nothing between two requests: no session is minted, for a host that opens with initialize neither.',
                minting: {
                    keepsSeconds: 0,
                    description: "The server mints the operation's key, and a write's memory id, anew at each call, never the model, keeping nothing between its "
                        + 'replicas: a call asked again is another write.',
                    inputs: { ...MCP_WRITING_SAID },
                },
                authorization: {
                    protectedResourceMetadataOperation: 'getProtectedResourceMetadata',
                    authorizationServerMetadataOperation: 'getAuthorizationServerMetadata',
                    authorizeOperation: 'oauthAuthorize',
                    tokenOperation: 'oauthToken',
                    scheme: {
                        type: 'oauth2',
                        description: 'The hosted MCP, at the edge: OAuth 2.1 with PKCE S256 and the resource indicator; the token is an edge credential.',
                        flows: {
                            authorizationCode: {
                                authorizationUrl: 'https://api.example.invalid/oauth/authorize',
                                tokenUrl: 'https://api.example.invalid/oauth/token',
                                refreshUrl: 'https://api.example.invalid/oauth/token',
                                scopes: { genesysbrain: 'The operations the edge credential may do.' },
                            },
                        },
                    },
                },
            },
        },
        tools: {
            genesysbrain_ingest: {
                description: 'Writes a memory into a Space: answers the jobId, which genesysbrain_get_job follows, the document and the version it was '
                    + 'received into, and, where it names one, whether it bound the memory it replaces. A memory\'s history lives across memories: a change '
                    + 'or a correction is a new memory with replaces -- the document a search\'s row names, because changed or wrong --, which replaces '
                    + 'that whole memory, a fact of it that still holds written again, and keeps it with why it went. A memory written again under its '
                    + 'id, from the CLI and the SDKs, loses its past; a document is sent page by page from them too. A typed write names a declared '
                    + "type's version, its typeId and version from genesysbrain_types, and carries records of its fields in place of content: a value "
                    + "of another kind, a required field left out or a field the type does not hold is refused, each by its path; prose is its own write.",
                consent: ['masked'],
                withheld: ['memoryId', 'provenance'],
            },
            genesysbrain_get_job: {
                description: "An ingest job's state, by its jobId, and, where fields asks for laterStages (state,outcome,laterStages), how far its version's later stages have "
                    + 'come once it has succeeded: its brief and its records.',
            },
            genesysbrain_changes: {
                description: `What changed in the Spaces followed since the cursor of the last call, which you may read: ${changes.FEED_PROMISE}. Each document by its `
                    + 'ids, its version, its stage, its last change -- a version, a stage, an erasure, its deletion -- and how many it folded, never a value or a '
                    + 'name: read it again with genesysbrain_search. Pass the answer\'s cursor to the next call, and call again after nextPollMs.',
            },
            genesysbrain_spaces: {
                description: "The Spaces of the project the caller may read, each by its id and its name: the ones a search may name; and beside each, which "
                    + "names' families its project releases to the answer's model (release): the names genesysbrain_search's clear may mark.",
            },
            genesysbrain_types: {
                description: "The project's catalog, a page of its types' versions: each with its id, its origin, its state, who wrote it -- an "
                    + "administrator, or a writer by its class, never a person's id -- and its contract. A declared type is a shape agents share: write "
                    + 'records of an open declared version with genesysbrain_ingest by its typeId and version, read them with the records tool by its name.',
            },
            genesysbrain_search: {
                description: "Searches the Spaces named; the clear text only with the call's consent, each family as its project's switch and the credential's levels "
                    + "allow, at the hosted MCP its host's approval among them. A reply rendered in clear keeps its tags and gives, beside each, its value or why it "
                    + 'stays a tag (values): answer with the values, and call the tools with the tags. clear marks names the model that writes the '
                    + "answer is shown in clear, never the core; consent is how the reply comes back to you.",
                consent: ['masked', 'clear'],
                withheld: ['pad'],
            },
            ...TOOL_MCP_TOOLS,
        },
    },
};
