// The agent's tools opened to outside agents, one operation a tool of the table (packages/masker-wire/src/tools.ts): sealed on the
// core as the search is, its call the tool's as the agent writes it but for the names and words written in clear, which the masker masks as
// a question's; its reply masked and encrypted for the envelope's reply key, asked in clear a plan's, a page's, records' or a history's
// values sealed beside it. Each its SDKs' method, its CLI command `gb tools <tool>` and its local MCP tool `genesysbrain_<tool>`; never at the edge, which serves the search alone.

import { OPENED_TOOLS, OPENED_TOOL_NAMES, toolComputes, toolOperationId, toolReadsCatalog, toolRenders, type OpenedToolName } from '../../../masker-wire/src/index.ts';
import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { EncryptedReply, RenderedReply } from '../schemas/common.ts';
import { ToolResult, toolPayloadId } from '../schemas/tools.ts';
import { ENVELOPE_CODES, sealed } from './content.ts';
import { KEY_CONES_READ, REQUEST_PROOF_CODES, boundaryProblem, json, noStore, problems } from './shared.ts';

/** A tool's CLI command and MCP tool, by its name: `gb tools record-search`, `genesysbrain_record_search`. */
export const toolCommand = (name: OpenedToolName): string => `gb tools ${name.replaceAll('_', '-')}`;
export const toolMcpName = (name: OpenedToolName): string => `genesysbrain_${name}`;

/** What a tool's reply asked in clear is: a plan's handles, or a page's, records' or a history's tags, rendered beside it, another tool's reply masked all the same. */
const inClear = (name: OpenedToolName): string => (toolComputes(name)
    ? "asked in clear, the presentation app_encrypted.v1 naming each family's exit -- by the project's switch, the key and its app, read in the "
        + "first statement and again in the writes', with the session or the key that asked and the Spaces it reads, one withdrawn meanwhile "
        + "refused, 401 unauthorized or 403 not_a_member, nothing in clear --: each handle of its steps beside its value or why it stays a handle, the masker's rendering "
        + "sealed for rpk in the call that computes them (rendered, gbreply/1), which the core relays and cannot open, the request's release in the "
        + "project's audit; none let out, the reply is masked and says why (degradedReason)"
    : toolRenders(name) ? "asked in clear by a client that names the rendering it opens (GB-Rendering), the presentation app_encrypted.v1 naming each family's exit -- by the project's switch, the key and its app, read in the "
        + "first statement and again once the tool ran, with the session or the key that asked and the Spaces it reads, one withdrawn meanwhile refused, 401 "
        + "unauthorized or 403 not_a_member, nothing in clear --: each tag of the reply once beside its value or why it stays a tag (data's values), the "
        + "masker's rendering sealed for rpk (rendered, gbreply/1), which the core relays and cannot open, the request's release in the project's audit; a row "
        + 'replaced or taken from its reader between the two reads keeps its tags; a reply that holds no tag has no rendering and no release; no family let out, the reply is masked and says why (degradedReason)'
    : "asked in clear, masked all the same (MODE_UNSUPPORTED), the presentation naming each family's exit by the project's switch, the key and its app");

const description = (name: OpenedToolName): string => 'Safe and repeatable within the envelope\'s life, though a POST. The call is sealed for the masker as a search\'s question is, '
    + "op the tool's name, rpk required; the masker opens it and masks the names and words written in clear as it masks a question, against "
    + "the reader's view of the memory, and the core runs the tool on the masked call under the read the gate admitted: the envelope's Space "
    + 'and the Spaces past it the payload names. A call naming one the reader may not read is refused, 403 not_a_member -- 404 space_not_found '
    + 'for the project\'s owner or an administrator, who read every Space the project holds, and for a key\'s own Space that is gone --, naming '
    + 'its position in the payload\'s spaces (spacePositions), never the Space. The reply is the '
    + `tool's, masked as stored, encrypted by the core for rpk (gbcrep/1); ${inClear(name)}. A call the tool cannot read is refused by the tool by name, { error } in `
    + "the reply's data. Under a key, the key's "
    + "search operation; the search's limit.";

function toolOperation(name: OpenedToolName): Operation {
    const tool = OPENED_TOOLS[name];
    return {
        method: 'post',
        path: `/v1/projects/{projectId}/tools/${name.replaceAll('_', '-')}`,
        operationId: toolOperationId(name),
        tags: ['tools'],
        summary: tool.summary,
        description: `${tool.description} ${description(name)}`,
        security: [{ session: [] }, { apiKey: [] }],
        parameters: [param('ProjectId'), param('EnvelopeProof'), param('EndUser'), ...(toolRenders(name) ? [param('Rendering')] : [])],
        requestBody: sealed(),
        responses: {
            '200': toolComputes(name) || toolRenders(name) ? {
                description: `The tool's reply, masked, encrypted by the core for rpk (gbcrep/1); its ${toolComputes(name) ? 'handles' : 'tags'} rendered in clear, the masker's rendering beside it (gbreply/1).`,
                headers: noStore(),
                content: json(RenderedReply),
                'x-gb-reply': { profile: 'gbcrep/1', plaintext: ToolResult, replyKey: { in: 'envelope', member: 'rpk' }, rendered: 'gbreply/1' },
            } : {
                description: "The tool's reply, masked, encrypted by the core for rpk (gbcrep/1).",
                headers: noStore(),
                content: json(EncryptedReply),
                'x-gb-reply': { profile: 'gbcrep/1', plaintext: ToolResult, replyKey: { in: 'envelope', member: 'rpk' } },
            },
            ...problems('400', '401', '403', '404', '413', '429', '503'),
            ...boundaryProblem(),
        },
        'x-gb-plane': 'core',
        'x-gb-unit': 'IR-4',
        'x-gb-stability': 'stable',
        'x-gb-credential': 'bound',
        'x-gb-sealed': true,
        'x-gb-sealed-payload': `#/components/schemas/${toolPayloadId(name)}`,
        'x-gb-proof': 'envelope',
        'x-gb-idempotency': 'none',
        'x-gb-safe': true,
        'x-gb-cli': toolCommand(name),
        'x-gb-mcp': toolMcpName(name),
        'x-gb-round-trips': tool.roundTrips,
        'x-gb-next-step': KEY_CONES_READ,
        'x-gb-errors': [
            'invalid_request', 'reply_key_required', 'reply_key_invalid', ...ENVELOPE_CODES, ...REQUEST_PROOF_CODES,
            'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'project_not_active',
            'space_not_found', 'content_too_long', 'masker_unavailable', 'unavailable', 'rate_limited', 'deadline_exceeded',
            'end_user_mismatch', 'end_user_not_found', 'data_session_required', 'unstorable_text',
            // The one tool whose call needs the vector of its words.
            ...(name === 'record_search' ? ['model_provider_refused'] : []),
        ],
        'x-gb-session-use': 'data',
    };
}

/** The opened tools' operations, one a tool of the table, in its order. */
export const TOOL_OPERATIONS: readonly Operation[] = Object.freeze(OPENED_TOOL_NAMES.map(toolOperation));

/**
 * What a local MCP tool says of its call: the clear words masked; where the call names the catalog, the names held to it before the core
 * reads them; a Space the reader may not read refused by its position.
 */
const IN_CLEAR = 'asked in clear each of its tags comes once, beside its value or why it stays a tag (values): answer with the values, and call the tools with the tags.';
const promised = (name: OpenedToolName): string => `${toolReadsCatalog(name)
    ? 'The names and words written in clear are masked before the core reads them, and a type\'s, a field\'s or a filter\'s name reaches it only where '
        + 'the catalog holds it: a call naming any other is refused naming the member it stands in, never the name. The reply is masked' + (toolRenders(name) ? `, and ${IN_CLEAR}` : '.')
    : toolComputes(name) ? 'The names and words written in clear are masked before the core reads them; the reply is masked, and asked in clear its '
        + 'handles come with, beside each, its value or why it stays a handle (values): answer with the values, and call the tools with the handles.'
    : toolRenders(name) ? `The call holds no text in clear; the reply is masked, and ${IN_CLEAR}`
    : 'The names and words written in clear are masked before the core reads them; the reply is masked.'} A call naming a Space the reader may not `
    + 'read is refused naming its position among the call\'s Spaces, never the Space.';

/** Each opened tool's MCP tool on the local server: its summary, and the consent a search takes; a plan's handles and a page's, records' and a history's tags rendered in clear, another's reply masked. */
export const TOOL_MCP_TOOLS = Object.freeze(Object.fromEntries(OPENED_TOOL_NAMES.map((name) => [toolMcpName(name), {
    description: `${OPENED_TOOLS[name].summary} ${promised(name)}`,
    consent: ['masked', 'clear'] as ('masked' | 'clear')[],
}])));
