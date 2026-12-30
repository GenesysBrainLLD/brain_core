// THE PORT'S OWN VARIANTS OF THE VIEWS AND OF THE GATE'S OWN CHECKS: one for each site of tools/surface/views.ts and
// tools/surface/gate.ts that no other variant and no test of tools/surface/gate.test.ts makes red without it. Each expects the
// line its site prints, so that the site taken out leaves the variant without its reason; its origin names the site,
// `<file>:<line> <the rule>`, a name that stays when the file's lines move. A variant acts on the declaration's JSON form where
// the declaration can say what the rule refuses, and on one emission edited by hand where the emitter writes that part as the
// declaration says, whatever it says (packages/surface/src/emission.ts): a document's root and its operations' servers, the
// CLI's commands, their outputs and the local commands, MCP's tools, their operations, their schemas and the servers. One site
// no variant reaches: gate.ts's `does not load`, a committed emission that is not JSON, for a variant's emissions are the
// canonical JSON of an object (variants/apply.ts), which always loads; a file on disk reaches it, as tools/surface/check.ts reads it.

import { DECLARATION } from './names.ts';
import { CLI, CORE, EDGE, INTERNAL, JOB, MCP, SERVED_REFUSES, beforeH3, list, obj, op, pathOp, pop, prop, sch } from './helpers.ts';
import type { DeclarationMutation, EmissionMutation, EmissionName, Expected, JsonObject, Variant } from './types.ts';

const SERVED: EmissionName = 'openapi-served.json';

const at = (source: string, message: string): Expected => ({ source, message });
const onDecl = (message: string): Expected => at(DECLARATION, message);

/** A G0 line a variant on the declaration prints beside its reason, admitted (types.ts, g0Admitted); lines it must not print. */
type Extra = Partial<Pick<Variant, 'g0Admitted' | 'absent'>>;

const VARIANTS: Variant[] = [];

/** A variant on the declaration's JSON form, for the site `site` and its rule. */
function onDeclaration(id: string, site: string, rule: string, mutate: DeclarationMutation, expect: readonly Expected[], note: string, extra: Extra = {}): void {
    VARIANTS.push({ id, origin: { file: 'port', name: `${site} ${rule}` }, target: 'declaration', mutate, expect, note, ...extra });
}

/** A variant on one emission, edited by hand, for the site `site` and its rule. */
function onEmission(id: string, site: string, rule: string, target: EmissionName, mutate: EmissionMutation, expect: readonly Expected[], note: string, extra: Extra = {}): void {
    VARIANTS.push({ id, origin: { file: 'port', name: `${site} ${rule}` }, target, mutate, expect, note, ...extra });
}

/** A command of the CLI's view, by its name. */
function command(cli: JsonObject, name: string): JsonObject {
    const found = list(cli.commands, 'commands').map((c) => obj(c, 'a command')).find((c) => c.command === name);
    if (found === undefined) throw new TypeError(`no command ${name}`);
    return found;
}

/** The output of a command of the CLI's view at `status`. */
function output(cli: JsonObject, name: string, status: string): JsonObject {
    const found = list(command(cli, name).outputs, 'outputs').map((x) => obj(x, 'an output')).find((x) => x.status === status);
    if (found === undefined) throw new TypeError(`no output ${status} of ${name}`);
    return found;
}

/** A tool of MCP's view, by its server and its name. */
function tool(mcp: JsonObject, server: string, name: string): JsonObject {
    const found = list(mcp.tools, 'tools').map((t) => obj(t, 'a tool')).find((t) => t.server === server && t.name === name);
    if (found === undefined) throw new TypeError(`no tool ${server}/${name}`);
    return found;
}

const planes = (d: JsonObject): JsonObject => obj(d.planes, 'planes');
const cliOutput = (d: JsonObject, oid: string, status: string): JsonObject => obj(obj(op(d, oid)['x-gb-cli-output'], 'x-gb-cli-output')[status], `the CLI output ${status}`);

const GET_JOB = `GET ${JOB}`;

// ------------------------------------------------------------------------------------------------ views.ts: a plane's document (i)

onEmission('views_document_plane_mislabeled', 'views.ts:22', 'i: the document of a plane says that plane', CORE,
    (doc) => { doc['x-gb-plane'] = 'edge'; },
    [at(CORE, "x-gb-plane 'edge' in the core document")],
    'the root of the core\'s document names another plane: buildDocument writes the plane it builds, so only a hand edit says otherwise');

onEmission('views_document_public_flag_flipped', 'views.ts:24', 'i: the document says its plane\'s public flag', CORE,
    (doc) => { doc['x-gb-public'] = false; },
    [at(CORE, 'x-gb-public False, not True')],
    'the core\'s document says it is not public, which its plane is: buildDocument writes the plane\'s flag');

onDeclaration('views_internal_stability_on_the_core', 'views.ts:33', 'i: no internal operation in a public document',
    (d) => { op(d, 'getJob')['x-gb-stability'] = 'internal'; },
    [at(CORE, `${GET_JOB}: internal operation in a public document`), at(SERVED, `${GET_JOB}: internal operation in a public document`)],
    'an operation of the core declared internal: the public document, and the one the core serves, hold an operation no public client may call');

onEmission('views_operation_server_off_its_plane', 'views.ts:34', 'i: each operation on its plane\'s server', CORE,
    (doc) => { pathOp(doc, JOB, 'get').servers = [{ url: 'https://edge.{domain}' }]; },
    [at(CORE, `${GET_JOB}: operation servers ['https://edge.{domain}'] are not its plane's ['https://api.{domain}']`)],
    'one operation of the core\'s document sent to the edge\'s server: buildDocument gives every operation its plane\'s server');

onEmission('views_document_operation_renamed', 'views.ts:40, views.ts:44', 'i: a document holds its plane\'s operations, and no other', INTERNAL,
    (doc) => { pathOp(doc, '/v1/ingest', 'post').operationId = 'internalIngestRenamed'; },
    [
        at(INTERNAL, 'lacks POST /v1/ingest (internalIngestMasked), declared on plane internal'),
        at(INTERNAL, 'holds POST /v1/ingest (internalIngestRenamed), not declared on plane internal'),
    ],
    'the internal document\'s masked ingest under another operationId: the declared operation is lacking, and the document holds one the plane does not declare');

// ------------------------------------------------------------------------------------------------ views.ts: the CLI's view (j, k)

onDeclaration('views_cli_command_names_two_operations', 'views.ts:56', 'j: one CLI command, one operation',
    (d) => { op(d, 'getKey')['x-gb-cli'] = 'gb keys list'; },
    [onDecl('GET /v1/projects/{projectId}/keys/{keyId}: CLI command gb keys list names two operations')],
    'two operations declare the same command: the CLI could not tell which one a command line means');

onDeclaration('views_cli_local_command_taken_by_an_operation', 'views.ts:63', 'j: a local command is no operation\'s command',
    (d) => { op(d, 'getSurface')['x-gb-cli'] = 'gb init'; },
    [onDecl('cli.localCommands: local command gb init is also an operation\'s command')],
    'an operation takes the name of a local command, which never calls the surface');

onDeclaration('views_cli_local_command_without_its_next_step', 'views.ts:77', 'j: a local command says its line and its next step',
    (d) => { pop(obj(list(obj(d.cli, 'cli').localCommands)[0]), 'nextStep'); },
    [onDecl('cli.localCommands: local command gb init says no nextStep')],
    'a local command whose help says nothing of what its user does once it ran');

onDeclaration('views_cli_local_command_without_its_usage', 'views.ts:77', 'j: a local command says its line and its next step',
    (d) => { pop(obj(list(obj(d.cli, 'cli').localCommands)[0]), 'usage'); },
    [onDecl('cli.localCommands: local command gb init says no usage')],
    'a local command whose help says nothing of the line it reads');

/** `gb --admin`'s local command in the declaration's JSON form. */
const adminLocal = (d: JsonObject): JsonObject => obj(list(obj(d.cli, 'cli').localCommands).find((c) => obj(c).command === 'gb --admin'), 'gb --admin');

onDeclaration('views_cli_admin_calls_another_operation', 'views.ts:81', 'j: gb --admin calls the sign-in alone and keeps its session in the keychain or in memory',
    (d) => { adminLocal(d).calls = 'createEdgeToken'; },
    [onDecl("cli.localCommands: gb --admin calls 'createEdgeToken', not 'createSession': the administrator's session in the keychain, or in memory alone")],
    'gb --admin calling another operation than the sign-in, whose session is the one it keeps');

onDeclaration('views_cli_admin_of_another_use', 'views.ts:81', 'j: gb --admin calls the sign-in alone and keeps its session in the keychain or in memory',
    (d) => { adminLocal(d).use = 'data'; },
    [onDecl("cli.localCommands: gb --admin use 'data', not 'admin': the administrator's session in the keychain, or in memory alone")],
    'gb --admin asking a session of the data plane, which the administration\'s writes do not take');

onEmission('views_cli_command_maps_to_no_operation', 'views.ts:85', 'j: each command maps to its declared operation', CLI,
    (cli) => { command(cli, 'gb jobs get').operationId = 'getJobs'; },
    [at(CLI, 'gb jobs get: command gb jobs get (getJobs) maps to no declared operation')],
    'a command of the CLI\'s view names an operation the declaration does not have: buildCli writes each command\'s own operation');

onEmission('views_cli_command_on_another_path', 'views.ts:89', 'j: a command\'s method and path are its operation\'s', CLI,
    (cli) => { command(cli, 'gb jobs get').path = '/v1/jobs/{jobId}'; },
    [at(CLI, "gb jobs get: path '/v1/jobs/{jobId}' is not the operation's '/v1/projects/{projectId}/jobs/{jobId}'")],
    'the command calls another path than its operation\'s');

onEmission('views_cli_command_by_another_method', 'views.ts:89', 'j: a command\'s method and path are its operation\'s', CLI,
    (cli) => { command(cli, 'gb jobs get').method = 'delete'; },
    [at(CLI, "gb jobs get: method 'delete' is not the operation's 'get'")],
    'the command calls its operation\'s path by another method, a read made a deletion');

onEmission('views_cli_command_on_another_document', 'views.ts:91', 'j: a command\'s plane and document are its operation\'s', CLI,
    (cli) => { command(cli, 'gb jobs get').document = 'openapi-edge.json'; },
    [at(CLI, "gb jobs get: plane or document is not the operation's")],
    'the command reads its operation in the edge\'s document, where the core\'s holds it');

onEmission('views_cli_outputs_lack_a_2xx', 'views.ts:98', 'j: a command\'s outputs are its operation\'s 2xx', CLI,
    (cli) => { command(cli, 'gb apps create').outputs = list(command(cli, 'gb apps create').outputs).filter((x) => obj(x).status !== '200'); },
    [at(CLI, "gb apps create: outputs ['201'] are not the 2xx responses ['200', '201']")],
    'the CLI forgets the 200 of an operation that answers 200 and 201: an answer it would not know how to print');

onEmission('views_cli_output_decrypted_without_a_reply', 'views.ts:128', 'k: only an encrypted reply is decrypted', CLI,
    (cli) => { output(cli, 'gb jobs get', '200').kind = 'decrypted'; },
    [at(CLI, 'gb jobs get: output 200 decrypted, but the response is not an encrypted reply (x-gb-reply)')],
    'the CLI would decrypt an answer in clear, which no x-gb-reply describes');

onEmission('views_cli_output_reply_profile_moved', 'views.ts:130', 'k: the view says how the CLI opens the reply', CLI,
    (cli) => { obj(output(cli, 'gb chat history', '200').reply).profile = 'gbcrep/0'; },
    [at(CLI, 'gb chat history: output 200 does not say how the CLI opens the reply (profile and reply key of x-gb-reply)')],
    'the decrypted output names another profile than the reply\'s: the CLI would open it with the wrong one');

onEmission('views_cli_response_output_points_elsewhere', 'views.ts:134', 'k: a response output points at its response\'s schema', CLI,
    (cli) => { output(cli, 'gb jobs get', '200').schema = 'openapi-core.json#/paths/~1v1~1projects~1{projectId}~1jobs~1{jobId}/get/responses/200/description'; },
    [at(CLI, "gb jobs get: output 200 does not point at the operation's response schema")],
    'the output points at the response\'s description, not at the schema it prints');

onEmission('views_cli_decrypted_pointers_swapped', 'views.ts:137, views.ts:138', 'k: a decrypted output points at the plaintext, from its response', CLI,
    (cli) => {
        const x = output(cli, 'gb chat history', '200');
        [x.schema, x.from] = [x.from, x.schema];
    },
    [
        at(CLI, 'gb chat history: output 200 does not point at the plaintext of the encrypted reply (x-gb-reply)'),
        at(CLI, 'gb chat history: output 200 does not point at the response it decrypts'),
    ],
    'the decrypted output\'s two pointers swapped: it would print the encrypted reply and decrypt its plaintext');

onEmission('views_cli_reply_projection_from_the_response', 'views.ts:141', 'k: a projection of an encrypted reply takes from its plaintext', CLI,
    (cli) => { output(cli, 'gb auth edge-token', '201').from = 'openapi-core.json#/paths/~1v1~1edge-tokens/post/responses/201/content/application~1json/schema'; },
    [at(CLI, 'gb auth edge-token: projection 201 of an encrypted reply does not take from its plaintext (x-gb-reply)')],
    'the projection of the edge token\'s encrypted reply takes from the reply itself, not from its plaintext');

onDeclaration('views_cli_projection_without_a_store', 'views.ts:143', 'k: a secret\'s projection says where the secret goes',
    (d) => { pop(cliOutput(d, 'adoptKey', '201'), 'store'); },
    [at(CLI, 'gb keys adopt <keyId>: projection 201 declares no store')],
    'the adoption\'s key projected without a store: the CLI would not know where to put the key it does not print');

onEmission('views_cli_projection_without_stdout', 'views.ts:145', 'k: a projection has its stdout\'s schema', CLI,
    (cli) => { pop(output(cli, 'gb auth login', '201'), 'stdout'); },
    [at(CLI, 'gb auth login: projection 201 has no stdout schema')],
    'the login\'s projection without the schema of what it prints: buildCli always writes one');

onDeclaration('views_cli_projection_keeps_the_marked_secret', 'views.ts:153', 'k: no schema marked x-gb-secret in what the CLI prints',
    (d) => { cliOutput(d, 'createSession', '201').omit = []; },
    [at(CLI, 'gb auth login: CLI stdout of 201 holds a schema marked x-gb-secret')],
    'the login\'s projection omits nothing: its stdout holds the bearer, marked as a secret');

onDeclaration('views_cli_projection_keeps_a_nested_secret_name', 'views.ts:154', 'k: no property named like a secret in what the CLI prints, at any depth',
    (d) => {
        const created = sch(d, 'SessionCreated');
        obj(created.properties, 'properties').detail = { type: 'object', additionalProperties: false, properties: { token: { type: 'string' } } };
    },
    [at(CLI, 'gb auth login: CLI stdout of 201 holds a property named like a secret at detail.token')],
    'the session\'s answer gains a nested token, not marked: the login\'s projection, which omits the bearer by its top-level name, prints it');

onEmission('views_cli_projection_does_not_say_where', 'views.ts:155', 'k: a projection says where the secret went', CLI,
    (cli) => {
        const stdout = obj(output(cli, 'gb auth login', '201').stdout);
        pop(obj(stdout.properties), 'stored');
        stdout.required = list(stdout.required).filter((name) => name !== 'stored');
    },
    [at(CLI, 'gb auth login: CLI stdout of 201 does not say where the secret went (stored)')],
    'the login\'s stdout without `stored`: buildCli always adds it');

onEmission('views_cli_empty_output_of_a_response_with_content', 'views.ts:157', 'k: an empty output only for a response with no content', CLI,
    (cli) => { output(cli, 'gb jobs get', '200').kind = 'empty'; },
    [at(CLI, 'gb jobs get: output 200 empty, but the response has content')],
    'the job\'s state printed as nothing, though its response has content');

onEmission('views_cli_output_of_an_unknown_kind', 'views.ts:159', 'k: an output is of a known kind', CLI,
    (cli) => { output(cli, 'gb jobs get', '200').kind = 'table'; },
    [at(CLI, "gb jobs get: output 200 of kind 'table'")],
    'an output of a kind the CLI does not have');

onEmission('views_cli_local_commands_edited', 'views.ts:167', 'j: the view\'s local commands are the declaration\'s', CLI,
    (cli) => { obj(list(cli.localCommands)[0]).description = 'Edited by hand.'; },
    [at(CLI, "localCommands are not the declaration's")],
    'a local command\'s description edited in the CLI\'s view: buildCli copies the declaration\'s');

// ------------------------------------------------------------------------------------------------ views.ts: MCP's view (k)

onDeclaration('views_mcp_tool_on_a_plane_no_server_serves', 'views.ts:182', 'k: an MCP tool on a plane an MCP server serves',
    (d) => { op(d, 'internalIngestMasked')['x-gb-mcp'] = 'genesysbrain_masked_ingest'; },
    [onDecl('POST /v1/ingest: MCP tool genesysbrain_masked_ingest on plane internal, which no MCP server serves')],
    'the masked ingest exposed as an MCP tool: no MCP server serves the internal plane');

onDeclaration('views_mcp_tool_without_a_definition', 'views.ts:192', 'k: each MCP tool has its definition',
    (d) => { op(d, 'getJob')['x-gb-mcp'] = 'genesysbrain_job_state'; },
    [onDecl('mcp.tools: MCP tool genesysbrain_job_state has no definition in mcp.tools')],
    'the job\'s state under a tool mcp.tools does not define: no description, no consent');

onDeclaration('views_mcp_definition_of_no_tool', 'views.ts:193', 'k: each MCP definition is a tool\'s',
    (d) => { obj(obj(d.mcp, 'mcp').tools, 'tools').genesysbrain_unused = { description: 'A tool no operation declares.' }; },
    [onDecl('mcp.tools: mcp.tools defines genesysbrain_unused, which no operation declares')],
    'a tool defined that no operation declares');

onDeclaration('views_mcp_tool_of_two_operations', 'views.ts:199', 'k: a tool is one operation of its server',
    (d) => { op(d, 'listProjects')['x-gb-mcp'] = 'genesysbrain_spaces'; },
    [onDecl("mcp.tools: MCP tool genesysbrain_spaces maps to ['listProjects', 'listSpaces'] on server local: a tool is one operation of its server"),
        at('G0', 'the emitter fails on mcp.json: Error: tool genesysbrain_spaces maps 2 operations on server local')],
    'the projects\' list put under the local server\'s tool of the Spaces: a call names its tool and no operation, so the server would have to choose '
        + 'between two, and the emitter refuses to write the view',
    { g0Admitted: 'G0: the emitter fails on mcp.json' });

onEmission('views_mcp_tool_lacks_an_operation', 'views.ts:209', 'k: a tool\'s operations are the declared ones', MCP,
    (mcp) => { tool(mcp, 'local', 'genesysbrain_get_job').operations = []; },
    [at(MCP, "local/genesysbrain_get_job: operations [] are not the declared ['getJob']")],
    'the job\'s tool without its operation: buildMcp writes the operation of each tool');

onEmission('views_mcp_tool_operation_on_another_method', 'views.ts:212', 'k: a tool\'s operation is called as declared', MCP,
    (mcp) => { obj(list(tool(mcp, 'local', 'genesysbrain_get_job').operations)[0]).method = 'post'; },
    [at(MCP, 'local/genesysbrain_get_job: operation getJob with another method or path')],
    'the job\'s tool calls its operation with another method');

onEmission('views_mcp_tool_without_an_input_schema', 'views.ts:231', 'k: a tool has its input schema', MCP,
    (mcp) => { pop(tool(mcp, 'local', 'genesysbrain_get_job'), 'inputSchema'); },
    [at(MCP, 'local/genesysbrain_get_job: no inputSchema')],
    'the job\'s tool without its input schema: buildMcp always writes one');

onEmission('views_mcp_tool_input_not_an_object', 'views.ts:235', 'k: a tool\'s schemas are objects', MCP,
    (mcp) => { obj(tool(mcp, 'local', 'genesysbrain_get_job').inputSchema).type = 'array'; },
    [at(MCP, 'local/genesysbrain_get_job: inputSchema is not of type object')],
    'the job\'s tool takes an array: an MCP tool\'s arguments are an object');

onEmission('views_mcp_lacks_a_tool', 'views.ts:240', 'k: MCP\'s view holds every declared tool', MCP,
    (mcp) => { mcp.tools = list(mcp.tools).filter((t) => !(obj(t).server === 'hosted' && obj(t).name === 'genesysbrain_get_job')); },
    [at(MCP, 'lacks tool genesysbrain_get_job on server hosted')],
    'the hosted server\'s job tool missing from the view');

onEmission('views_mcp_server_on_another_plane', 'views.ts:244', 'k: an MCP server\'s plane is the declaration\'s', MCP,
    (mcp) => { obj(obj(mcp.servers).local).plane = 'edge'; },
    [at(MCP, "local: server plane is not the declaration's")],
    'the local MCP server said to serve the edge: buildMcp copies the declaration\'s servers');

onDeclaration('views_mcp_authorization_names_a_core_operation', 'views.ts:250', 'k: the hosted server\'s authorization names operations of their planes',
    (d) => { obj(obj(obj(obj(d.mcp, 'mcp').servers, 'servers').hosted, 'hosted').authorization, 'authorization').protectedResourceMetadataOperation = 'getJob'; },
    [at(MCP, "hosted: authorization protectedResourceMetadataOperation names 'getJob', which is not a edge operation")],
    'the protected resource\'s metadata named by an operation of the core: the hosted MCP server is the edge\'s');

// ------------------------------------------------------------------------------------------------ gate.ts: the declaration's planes, G0

onDeclaration('gate_declaration_without_a_plane', 'gate.ts:66, gate.ts:107, gate.ts:120', 'G0, the planes: every plane, every document',
    (d) => { pop(planes(d), 'internal'); },
    [
        at('G0', 'the emitter fails on the declaration: Error: the declaration emits no openapi-internal.json'),
        onDecl('planes: no plane internal'),
        onDecl("planes: documents ['openapi-core.json', 'openapi-edge.json'] are not ['openapi-core.json', 'openapi-edge.json', 'openapi-internal.json']"),
    ],
    'the internal plane removed: the emitter has no internal document to make, and the declaration lacks a plane and its document',
    { g0Admitted: 'G0: the emitter fails on the declaration' });

onDeclaration('gate_declaration_with_a_plane_of_its_own', 'gate.ts:103, gate.ts:120', 'the planes: none but the surface\'s',
    (d) => {
        planes(d).audit = { document: 'openapi-audit.json', public: false, securitySchemes: ['session'], server: { url: 'https://audit.internal.invalid' }, description: 'A plane of its own.' };
    },
    [
        onDecl("planes: plane audit not in ['core', 'edge', 'internal']"),
        onDecl("planes: documents ['openapi-core.json', 'openapi-edge.json', 'openapi-internal.json', 'openapi-audit.json'] are not ['openapi-core.json', 'openapi-edge.json', 'openapi-internal.json']"),
    ],
    'a fourth plane, with a document of its own: the surface has three planes and three documents');

onDeclaration('gate_internal_plane_on_the_core_host', 'gate.ts:112', 'the planes: the internal plane has no public plane\'s server',
    (d) => { obj(planes(d).internal, 'the internal plane').server = { url: 'https://api.{domain}' }; },
    [onDecl("planes.internal: server 'https://api.{domain}' is a public plane's")],
    'the internal plane served on the core\'s host: what takes masked content would be reachable from outside');

onDeclaration('gate_edge_plane_not_public', 'gate.ts:113', 'the planes: each public as the surface says',
    (d) => { obj(planes(d).edge, 'the edge plane').public = false; },
    [onDecl('planes.edge: public False, not True')],
    'the edge declared not public: it is the plane the world reaches');

onDeclaration('gate_internal_plane_admits_an_api_key', 'gate.ts:116', 'the planes: each plane\'s security schemes',
    (d) => { obj(planes(d).internal, 'the internal plane').securitySchemes = ['session', 'apiKey']; },
    [onDecl("planes.internal: securitySchemes ['session', 'apiKey'], not ['maskerService', 'session']")],
    'the internal plane admits an API key: its scheme is the session alone');

onDeclaration('gate_operation_on_an_undeclared_plane', 'gate.ts:123', 'the planes: each operation on a declared plane',
    (d) => { op(d, 'internalIngestMasked')['x-gb-plane'] = 'archive'; },
    [onDecl("POST /v1/ingest: x-gb-plane 'archive' is not a declared plane")],
    'the internal ingest on a plane the declaration does not have: no document holds it');

onDeclaration('gate_problem_action_left_out_of_the_schema', 'gate.ts:134', 'the problem table\'s actions are the Problem schema\'s',
    (d) => {
        const action = prop(sch(d, 'Problem'), 'action');
        action.enum = list(action.enum).filter((value) => value !== 'none');
    },
    [onDecl("#/components/schemas/Problem: the action none of not_found is not among the problem's actions")],
    'the Problem schema without the action none, which not_found and other codes answer: a refusal\'s body its own description refuses');

// ------------------------------------------------------------------------------------------------ gate.ts: the served document

onDeclaration('gate_served_operation_sealed_before_h3', 'gate.ts:163', 'served: no operation sealed before H3 is built',
    (d) => { beforeH3(d); op(d, 'getJob')['x-gb-sealed'] = true; },
    [at(SERVED, `${GET_JOB}: getJob is sealed before H3 is built`)],
    'the job\'s state sealed: the document served before H3 would ask for an envelope no client can make yet');

// On the honest declaration: the job's state, which names no later unit, made to name a unit built alone in x-gb-since.
// Not in the world of before4bis1 (helpers.ts): the projection refuses the variant, and the served document committed in
// its place is the honest one's (apply.ts), which the gate would read against that world's declaration.
onDeclaration('gate_served_projection_refused', 'gate.ts:196', 'served: the declaration projects on its units built',
    (d) => { op(d, 'getJob')['x-gb-since'] = { '4-bis/0': { parameters: [] } }; },
    [at(SERVED, 'the declaration does not project on its units built: getJob names 4-bis/0 in x-gb-since, a unit built: fold it into the operation')],
    'the job\'s state names in x-gb-since a unit that is built: the projection refuses it, and the gate says so beside G0\'s line',
    { g0Admitted: SERVED_REFUSES });

// ------------------------------------------------------------------------------------------------ the values a message prints:
// those of the views and of the gate, as Python's str() and repr() print them -- None for a member absent, True for
// true --, and a line without its where where Python's names none. Each is red for a line that JavaScript's own printing
// would give instead: undefined, true, a where that names undefined.

onEmission('views_document_operation_without_its_plane', 'views.ts:40', 'i: an operation\'s plane, absent, printed None', CORE,
    (doc) => { pop(pathOp(doc, '/v1/projects', 'get'), 'x-gb-plane'); },
    [at(CORE, 'GET /v1/projects: x-gb-plane None in the core document')],
    'an operation of the core\'s document without its plane: printed None, never undefined');

onDeclaration('views_local_commands_without_their_names', 'views.ts:76, views.ts:86', 'j: the local commands, their names absent, printed None',
    (d) => { obj(d.cli, 'cli').localCommands = [{ calls: 'createSession' }]; },
    [onDecl("cli.localCommands: local commands [None], not the closed set ['gb --admin', 'gb init', 'gb mcp serve', 'gb profile add', 'gb shell']"),
        onDecl('cli.localCommands: local command None calls the surface or stores a secret: only gb --admin does')],
    'one local command, which calls the surface and has no name: printed None, never undefined');

onEmission('views_cli_command_without_its_name', 'views.ts:98', 'j: a command without its name, printed None and without a where', CLI,
    (cli) => { pop(command(cli, 'gb projects list'), 'command'); },
    [at(CLI, 'command None (listProjects) maps to no declared operation')],
    'a command of the CLI\'s view without its name: printed None, and no where, which it has none of; never undefined, twice',
    { absent: [at(CLI, 'None: command None'), at(CLI, 'undefined')] });

onEmission('views_cli_output_status_a_number', 'views.ts:112', 'j: the outputs\' statuses, as values', CLI,
    (cli) => { output(cli, 'gb projects list', '200').status = 200; },
    [at(CLI, "gb projects list: outputs [200] are not the 2xx responses ['200']")],
    'an output\'s status written as a number: the value compared and printed, 200; never its text, \'200\', compared and nothing printed');

onDeclaration('views_mcp_tool_on_a_plane_true', 'views.ts:197', 'k: an MCP tool\'s plane, as a value', (d) => { op(d, 'edgeGetJob')['x-gb-plane'] = true; },
    [onDecl(`${GET_JOB}: MCP tool genesysbrain_get_job on plane True, which no MCP server serves`)],
    'the edge\'s job status, an MCP tool\'s, on a plane written true: printed True, never true');

onEmission('views_mcp_tool_without_its_server', 'views.ts:230', 'k: a tool\'s server, absent, printed None', MCP,
    (mcp) => { pop(tool(mcp, 'local', 'genesysbrain_get_job'), 'server'); },
    [at(MCP, 'None/genesysbrain_get_job: tool genesysbrain_get_job on server None maps to no declared operation')],
    'a tool of MCP\'s view without its server: printed None, where and message, never undefined');

onEmission('views_mcp_tool_operation_without_its_id', 'views.ts:231', 'k: a tool\'s operations, as values', MCP,
    (mcp) => { pop(obj(list(tool(mcp, 'local', 'genesysbrain_get_job').operations)[0], 'an operation'), 'operationId'); },
    [at(MCP, "local/genesysbrain_get_job: operations [None] are not the declared ['getJob']")],
    'a tool\'s operation without its operationId: printed [None], never [\'undefined\']');

onEmission('gate_served_operation_without_its_id', 'gate.ts:151', 'served: an operationId absent, printed None', SERVED,
    (doc) => {
        const o = pathOp(doc, JOB, 'get');
        pop(o, 'operationId');
        o['x-gb-since'] = {};
    },
    [at(SERVED, `${GET_JOB}: None carries x-gb-since in the served document`),
        at(SERVED, `holds GET ${JOB} (None), not declared on plane core`)],
    'the served job status without its operationId and with an x-gb-since: printed None, never undefined (views.ts:52, the document\'s operations)');

onDeclaration('gate_internal_plane_without_its_url', 'gate.ts:113', 'the planes: an url absent is None, the internal plane\'s host',
    (d) => { pop(obj(planes(d).internal, 'the internal plane').server as JsonObject, 'url'); },
    [onDecl("planes.internal: server None is a public plane's")],
    'the internal plane\'s server without its url: read as None, which the public planes\' set of hosts holds, and '
        + 'reported as a public plane\'s host; never undefined compared with null');

// ------------------------------------------------------------------------------------------------ gate.ts: the boundary's common response
// What the core's boundary answers on any of its operations is described once, and each operation of the core's planes
// answers it at its default. One variant for each of the rule's sites, each red on the declaration and on every document
// that holds the site; the rule's tests are tools/surface/gate.test.ts's.

const BOUNDARY = "#/components/responses/BoundaryProblem: the boundary's common response";
const boundaryResponse = (d: JsonObject): JsonObject => obj(obj(obj(d.components, 'components').responses, 'responses').BoundaryProblem, 'the boundary\'s common response');
const responsesOf = (d: JsonObject, oid: string): JsonObject => obj(op(d, oid).responses, `the responses of ${oid}`);
const onEveryHolder = (message: string): Expected[] => [onDecl(message), at(CORE, message), at(INTERNAL, message), at(SERVED, message)];

onDeclaration('gate_boundary_default_taken_out', 'gate.ts:198', "boundary: each operation of the core's planes answers the common response at its default",
    (d) => { pop(responsesOf(d, 'getJob'), 'default'); },
    [onDecl(`${GET_JOB}: getJob has no default response`), at(CORE, `${GET_JOB}: getJob has no default response`), at(SERVED, `${GET_JOB}: getJob has no default response`)],
    'the job\'s state without the boundary\'s common response: its document would not say that its route may answer 413, 415 or 408, which the boundary answers on it');

onDeclaration('gate_boundary_default_the_problem_response', 'gate.ts:200', 'boundary: nothing else at an operation\'s default',
    (d) => { responsesOf(d, 'getJob').default = { $ref: '#/components/responses/Problem' }; },
    [CORE, SERVED].map((source) => at(source, `${GET_JOB}: getJob answers {'$ref': '#/components/responses/Problem'} at default, not the boundary's common response`))
        .concat([onDecl(`${GET_JOB}: getJob answers {'$ref': '#/components/responses/Problem'} at default, not the boundary's common response`)]),
    'the job\'s default: the problem response, which says no code the boundary answers, at the job\'s default');

onDeclaration('gate_boundary_default_on_an_edge_operation', 'gate.ts:203', 'boundary: the edge\'s own common response on an edge operation',
    (d) => { responsesOf(d, 'edgeGetJob').default = { $ref: '#/components/responses/BoundaryProblem' }; },
    [onDecl(`${GET_JOB}: edgeGetJob, an edge operation, answers {'$ref': '#/components/responses/BoundaryProblem'} at default, not the edge's common response`),
        at(EDGE, `${GET_JOB}: edgeGetJob, an edge operation, answers {'$ref': '#/components/responses/BoundaryProblem'} at default, not the edge's common response`)],
    'the edge\'s job status answers the core boundary\'s codes: the edge is the masker\'s boundary, whose common errors are the edge\'s own response');

onDeclaration('gate_boundary_common_response_taken_out', 'gate.ts:209', 'boundary: the common response is there',
    (d) => { pop(obj(obj(d.components, 'components').responses, 'responses'), 'BoundaryProblem'); },
    onEveryHolder(`${BOUNDARY} is not there`),
    'the common response of the boundary\'s errors taken out: what the boundary answers on any operation is in no document');

onDeclaration('gate_boundary_common_response_as_json', 'gate.ts:213', 'boundary: the common response is a problem of the table',
    (d) => { boundaryResponse(d).content = { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } }; },
    onEveryHolder(`${BOUNDARY} answers {'application/json': {'schema': {'$ref': '#/components/schemas/Problem'}}}, not application/problem+json`),
    'the boundary\'s refusals said to be application/json: every refusal of the core is application/problem+json');

onDeclaration('gate_boundary_common_response_names_an_issue', 'gate.ts:218', 'boundary: the common response names codes on the wire alone',
    (d) => { list(boundaryResponse(d)['x-gb-errors'], 'x-gb-errors').push('malformed_parameter'); },
    onEveryHolder(`${BOUNDARY} names malformed_parameter, which does not travel on the wire in the problem table`),
    'a code that left the wire among the boundary\'s: malformed_parameter is an issue of invalid_request, never a refusal\'s code');

onDeclaration('gate_boundary_common_response_without_the_417', 'gate.ts:223', 'boundary: the common response\'s codes are BOUNDARY_CODES',
    (d) => { boundaryResponse(d)['x-gb-errors'] = list(boundaryResponse(d)['x-gb-errors'], 'x-gb-errors').filter((code) => code !== 'expectation_failed'); },
    onEveryHolder(`${BOUNDARY}'s x-gb-errors ['not_found', 'method_not_allowed', 'invalid_request', 'unstorable_text', 'unsupported_media_type', 'body_too_large', 'body_too_complex', 'malformed_body', 'request_timeout', 'deadline_exceeded', 'internal'] is not the problem table's BOUNDARY_CODES, in their order: missing ['expectation_failed'], extra []`),
    'the 417 of an expectation the boundary does not meet left out of the boundary\'s codes: a list typed again, which forgets one');

/** The variants of the views and of the gate's own checks, each red for its site's reason. */
export const PORT_VIEWS: Variant[] = VARIANTS;
