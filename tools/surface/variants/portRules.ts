// THE GATE'S OWN VARIANTS OF ITS RULES: one for each rule of the gate's rules (tools/surface/rules.ts) that no other
// variant and no test of the gate proves, so that the rule's call of problem( removed alone is red
// here, where every other suite of the gate (variants.test.ts, gate.test.ts) stays green. Each changes the declaration's
// JSON form, or one emission by hand where the rule reads a document alone, so that the rule prints its line, and expects
// that line from its source; a variant that reaches several such rules expects each. Each names the rule's line in
// rules.ts and the rule: what is proved is the rule, and a line number moves with the file. The operations they touch
// are, where they can be, ones the core's document holds and the CLI names, and no MCP tool: listProjects first, which is
// served, so that a variant that changes it prints the served document's lines too, which the judge admits beside its
// rule's. One that changes the view the CLI's probe reads (its report differs from the honest one) carries the probe's
// expectation.

import { honestDeclaration } from './apply.ts';
import { DECLARATION } from './names.ts';
import {
    CORE, JOB, SEARCH, SERVED_REFUSES, SERVED_REFUSES_WHY, before4bis1, clone, dropParameter, list, obj, op, operations, parameters, pathOp, pop, prop,
    ref, remove, sch, schemas, sref,
} from './helpers.ts';
import type { Json } from '../../../packages/surface/src/describe.ts';
import type { DeclarationMutation, EmissionMutation, EmissionName, Expected, JsonObject, ProbeExpectation, Variant } from './types.ts';

const at = (source: string, message: string): Expected => ({ source, message });
const onDecl = (message: string): Expected => at(DECLARATION, message);

const PROJECTS = 'GET /v1/projects';
const EDGE_TOKENS = 'POST /v1/edge-tokens';
const GET_JOB = `GET ${JOB}`;
const SEARCHING = `POST ${SEARCH}`;
const LISTING = 'POST /v1/projects/{projectId}/identity-lists';
const SERVED: EmissionName = 'openapi-served.json';

/** The probe's expectation on a variant here that changes the CLI's view where the probe reads it. */
const probe = (verdict: 'red' | 'green', why: string): ProbeExpectation => ({ verdict, from: 'port', why });

/** A variant of a rule: the rule it is for, by its line in rules.ts and its words. */
function rule(line: number, words: string, id: string, mutate: DeclarationMutation, expect: readonly Expected[], note: string,
    extra: Partial<Pick<Variant, 'g0Admitted' | 'adapted' | 'probe' | 'absent'>> = {}): Variant {
    return { id, origin: { file: 'port', name: `rules.ts:${line} ${words}` }, target: 'declaration', mutate, expect, note, ...extra };
}

function ruleOnEmission(line: number, words: string, id: string, target: EmissionName, mutate: EmissionMutation, expect: readonly Expected[], note: string): Variant {
    return { id, origin: { file: 'port', name: `rules.ts:${line} ${words}` }, target, mutate, expect, note };
}

const responses = (o: JsonObject): JsonObject => obj(o.responses, 'responses');
const response = (o: JsonObject, status: string): JsonObject => obj(responses(o)[status], `response ${status}`);
const since = (o: JsonObject): JsonObject => obj(o['x-gb-since'], 'x-gb-since');
const errors = (o: JsonObject) => list(o['x-gb-errors'], 'x-gb-errors');
const params = (o: JsonObject) => list(o.parameters, 'parameters');
const projection = (o: JsonObject, status: string): JsonObject => obj(obj(o['x-gb-cli-output'], 'x-gb-cli-output')[status], `projection ${status}`);

/** Where the declaration's JSON form holds an operation, as the gate's walk of every $ref names it: #/operations/<its index>. */
function atOperation(oid: string): string {
    const index = operations(honestDeclaration() as JsonObject).findIndex((o) => o.operationId === oid);
    if (index < 0) throw new TypeError(`no operation ${oid}`);
    return `#/operations/${index}`;
}

export const PORT_RULES: readonly Variant[] = [
    // ---- the encrypted reply, gbcrep/1 (checkReplies)
    rule(386, 'x-gb-reply is not an object', 'port_reply_not_an_object',
        (d) => { response(op(d, 'createEdgeToken'), '201')['x-gb-reply'] = 'gbcrep/1'; },
        [onDecl(`${EDGE_TOKENS}: response 201: x-gb-reply is not an object`)],
        'x-gb-reply written as the profile alone, a string: its plaintext and the origin of its reply key undeclared',
        { probe: probe('green', 'the 201 names no plaintext the probe can plant a canary in: gb auth edge-token is no longer an output '
            + "with a secret (3, not 4), and no stdout reveals one; the reply's form is the gate's to see") }),
    rule(393, 'x-gb-reply holds members of its own', 'port_reply_with_another_member',
        (d) => { obj(response(op(d, 'createEdgeToken'), '201')['x-gb-reply']).cipher = 'A256GCM'; },
        [onDecl(`${EDGE_TOKENS}: x-gb-reply of response 201 holds ['cipher']: its members are profile, plaintext, replyKey, rendered and description`)],
        "a member x-gb-reply's closed form has not: the profile alone says the cipher"),
    rule(399, 'the plaintext of x-gb-reply does not resolve', 'port_reply_plaintext_unresolved',
        (d) => { obj(response(op(d, 'createEdgeToken'), '201')['x-gb-reply']).plaintext = sref('EdgeTokenPlaintext'); },
        [onDecl(`${EDGE_TOKENS}: the plaintext of response 201 (x-gb-reply) is not a schema that resolves`),
            onDecl(`${atOperation('createEdgeToken')}/responses/201/x-gb-reply/plaintext: $ref #/components/schemas/EdgeTokenPlaintext does not resolve`)],
        "the plaintext named by a component the declaration does not hold; every $ref resolves (rules.ts:629) is the same pointer's, "
            + "where the walk of the declaration finds it: the schemas' own check prints the same words at the reply's plaintext",
        { probe: probe('green', 'the plaintext resolves to no schema: gb auth edge-token is no longer an output with a secret (3, not 4), '
            + "and no stdout reveals one; the pointer is the gate's to see") }),
    rule(574, 'a rendering of another profile', 'port_search_rendering_of_another_profile',
        (d) => { obj(response(op(d, 'search'), '200')['x-gb-reply']).rendered = 'gbreply/2'; },
        [onDecl(`${SEARCHING}: response 200 declares the rendering 'gbreply/2', not gbreply/1: the masker's one rendering beside a reply`),
            onDecl(`${SEARCHING}: response 200 answers a reply with a rendering beside it, and its x-gb-reply declares none: what it is and who seals it are undeclared`),
            onDecl(`${SEARCHING}: response 200 declares x-gb-reply and answers no encrypted reply: an object with the only member reply, the compact JWE of gbcrep/1 (five segments, the second empty)`),
            onDecl('search 200 answers #/components/schemas/RenderedReply in clear: a content route of the core answers only an encrypted form, gbcrep/1 for the reply key and the masker\'s rendering beside it, never the masked in clear')],
        'the rendering beside the search\'s reply named by a profile the clients do not open: the body read as no encrypted form'),
    rule(577, 'a rendering beside a reply its x-gb-reply does not declare', 'port_search_rendering_undeclared',
        (d) => { pop(obj(response(op(d, 'search'), '200')['x-gb-reply']), 'rendered'); },
        [onDecl(`${SEARCHING}: response 200 answers a reply with a rendering beside it, and its x-gb-reply declares none: what it is and who seals it are undeclared`),
            onDecl(`${SEARCHING}: response 200 declares x-gb-reply and answers no encrypted reply: an object with the only member reply, the compact JWE of gbcrep/1 (five segments, the second empty)`),
            onDecl('search 200 answers #/components/schemas/RenderedReply in clear: a content route of the core answers only an encrypted form, gbcrep/1 for the reply key and the masker\'s rendering beside it, never the masked in clear')],
        'the search\'s body carrying a rendering beside its reply, the response declaring none: the body read as no encrypted form'),
    rule(400, 'the plaintext of x-gb-reply is itself an encrypted reply', 'port_reply_plaintext_encrypted',
        (d) => { obj(response(op(d, 'createEdgeToken'), '201')['x-gb-reply']).plaintext = sref('EncryptedReply'); },
        [onDecl(`${EDGE_TOKENS}: the plaintext of response 201 (x-gb-reply) is itself an encrypted reply`)],
        'a reply whose plaintext is another JWE: the client opens nothing it can read',
        { probe: probe('green', 'the plaintext is a JWE, with no secret by name or marker: gb auth edge-token is no longer an output with a '
            + "secret (3, not 4), and no stdout reveals one; a reply in a reply is the gate's to see") }),
    rule(424, 'a reply key in the body without reply_key_invalid', 'port_reply_key_without_its_code',
        (d) => { remove(errors(op(d, 'createEdgeToken')), 'reply_key_invalid'); },
        [onDecl(`${EDGE_TOKENS}: the reply key of response 201 in the body without reply_key_invalid`)],
        'the reply key taken from the body, and the code that refuses a bad one gone from the operation'),
    rule(427, 'rpk of the envelope on an operation that is not sealed under its envelope', 'port_sealed_search_under_the_request_proof',
        (d) => { op(d, 'search')['x-gb-proof'] = 'request'; },
        [onDecl(`${SEARCHING}: the reply key of response 200 is rpk of the envelope, on an operation that is not sealed`),
            onDecl(`${SEARCHING}: x-gb-proof 'request' without GB-Request-Proof`),
            onDecl(`${SEARCHING}: sealed with x-gb-proof 'request'`)],
        "the sealed search said to take the request proof: its reply key, rpk of the envelope, has no envelope proof to cover it, "
            + 'and the request proof it names is not there (rules.ts:826, 835)'),
    // ---- the roles (checkRoles)
    rule(457, 'a POST in no list of the creations, the safe POSTs and the exceptions', 'port_projects_listed_by_a_post',
        (d) => { op(d, 'listProjects').method = 'post'; },
        [onDecl('POST /v1/projects: listProjects, a POST, is in no list of the creations, the safe POSTs and the declared exceptions: exactly one')],
        'a read made a POST: neither a creation with its key, nor a safe POST, nor a declared exception'),
    rule(483, 'content already masked on an operation not of the masked ones', 'port_core_ingest_takes_masked_input',
        (d) => { op(d, 'ingestMemory')['x-gb-masked-input'] = true; },
        [onDecl("ingestMemory takes content already masked, and is not one of ['internalEdgeSearch', 'internalIngestMasked']")],
        "the core ingest said to take content already masked, which only the internal masked ingest and the edge's search do"),
    rule(670, 'a write declared repeatable, and not one of the repeatable writes', 'port_revocation_by_holder_repeatable',
        (d) => { op(d, 'revokeKeysHeldBy')['x-gb-repeatable'] = true; },
        [onDecl("revokeKeysHeldBy declared repeatable (x-gb-repeatable), and is not one of ['deleteApp', 'deleteCurrentSession', 'revokeKey']")],
        "the revocation of what a subject holds said repeatable: asked again it ends the keys issued since, a second effect a client would write unasked"),
    rule(502, 'the job status not requiring jobId and state', 'port_job_without_state_required',
        (d) => { sch(d, 'Job').required = ['jobId']; },
        [onDecl(`${GET_JOB}: getJob: the job status does not require jobId and state, which every selection of its fields holds`)],
        "the job's schema no longer requires its state"),
    rule(516, 'x-gb-secret on the response itself', 'port_session_delivery_marked_whole',
        (d) => { sch(d, 'SessionCreated')['x-gb-secret'] = true; },
        [onDecl('POST /v1/sessions: x-gb-secret at (the schema itself) of response 201, on the response itself or on a member of its composition: a secret is a top-level property')],
        "the session's delivery marked a secret as a whole: the projection omits by top-level name, and cannot omit the response",
        { probe: probe('red', "gb auth login's 201 carries a secret the projection cannot represent, the payload itself: it omits by "
            + 'top-level name') }),
    rule(584, 'a content route that answers no content', 'port_history_answers_nothing',
        (d) => { response(op(d, 'readHistory'), '200').content = {}; },
        [onDecl('readHistory 200 answers no content: a content route answers an encrypted form')],
        "the clear history's 200 without a body: a content route answers its content, encrypted"),
    rule(617, 'an operation with a session in none of the lists of uses', 'port_projects_renamed_without_a_use',
        (d) => { op(d, 'listProjects').operationId = 'listOwnProjects'; },
        [onDecl("listOwnProjects takes a session and is in none of the lists of the session's uses (admin, any, data): no use by default")],
        'an operation named outside the lists of uses keeps a session: no use is its by default'),
    rule(623, 'x-gb-session-use on an operation without a session', 'port_exchange_with_a_use',
        (d) => { op(d, 'createSession')['x-gb-session-use'] = 'any'; },
        [onDecl('POST /v1/sessions: createSession declares x-gb-session-use without a session')],
        'the exchange, which takes no credential, said to work under a session of any use'),
    // ---- x-gb-unit and x-gb-since (checkUnits)
    rule(664, 'x-gb-unit not a unit of the surface', 'port_unit_outside_the_surface',
        (d) => { op(d, 'listProjects')['x-gb-unit'] = 'the next unit'; },
        [onDecl(`${PROJECTS}: x-gb-unit 'the next unit' is not a unit of the surface`)],
        'an operation built by a unit the closed set does not know'),
    rule(673, 'x-gb-since not a map of units', 'port_since_as_a_text',
        (d) => { op(d, 'getJob')['x-gb-since'] = 'H3'; },
        [onDecl(`${GET_JOB}: x-gb-since is not a map of units to what each adds`)],
        "x-gb-since written as a unit's name: what the unit adds is not said"),
    // What a later unit adds to the job's state is read where that unit is not built (helpers.ts, before4bis1), the job's
    // state naming it in x-gb-since: the variants below that read that x-gb-since plant their change there.
    rule(677, 'x-gb-since naming a unit not of the surface', 'port_since_names_an_unknown_unit',
        (d) => { before4bis1(d); since(op(d, 'getJob'))['the next unit'] = {}; },
        [onDecl(`${GET_JOB}: x-gb-since names 'the next unit', not a unit of the surface`)],
        'a later unit the closed set does not know'),
    // A unit built named in x-gb-since, on the honest declaration: the job's state, which names no later unit, made to name
    // that unit alone. Not in the world of before4bis1: the projection refuses the variant, and the served document
    // committed in its place is the honest one's (apply.ts), which the gate would read against that world's declaration.
    rule(678, 'x-gb-since naming a unit built', 'port_since_names_a_unit_built',
        (d) => { op(d, 'getJob')['x-gb-since'] = { '4-bis/0': {} }; },
        [onDecl(`${GET_JOB}: x-gb-since names 4-bis/0, a unit built: what it adds is the operation's now`)],
        'what a built unit adds is the operation itself, not a later requirement',
        { g0Admitted: SERVED_REFUSES, adapted: SERVED_REFUSES_WHY }),
    rule(680, 'x-gb-since naming a unit with no object', 'port_since_unit_as_a_text',
        (d) => { before4bis1(d); since(op(d, 'getJob'))['4-bis/1'] = 'the session\'s use'; },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 is not an object`)],
        'what a later unit adds said in words, not as its members'),
    rule(683, 'x-gb-since with a member outside its closed set', 'port_since_adds_headers',
        (d) => { before4bis1(d); obj(since(op(d, 'getJob'))['4-bis/1']).headers = ['GB-Request-Proof']; },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 holds 'headers', not one of`)],
        'a member x-gb-since does not have: the request proof is among its parameters'),
    // Planted through a unit not built, in the world of before4bis1. The key on the job's state is the operation's own: the
    // unit that adds it is built.
    rule(685, 'x-gb-since adding a scheme the operation does not take', 'port_job_without_the_key_it_adds_later',
        (d) => { before4bis1(d); obj(since(op(d, 'getJob'))['4-bis/1']).security = ['edgeToken']; },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 adds the scheme edgeToken, which the operation does not take`)],
        'the job status said to take, from a later unit, an edge token it does not take'),
    rule(687, 'x-gb-since adding a parameter the operation does not take', 'port_since_adds_a_parameter_not_taken',
        (d) => { before4bis1(d); obj(since(op(d, 'getJob'))['4-bis/1']).parameters = ['GB-Session-Proof']; },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 adds the parameter GB-Session-Proof, which the operation does not take`)],
        'a later unit said to add a header the operation has not'),
    // Planted with a code the job's state does not answer: it answers rate_limited, its limits built.
    rule(689, 'x-gb-since adding a code x-gb-errors does not list', 'port_since_adds_a_code_not_listed',
        (d) => { before4bis1(d); list(obj(since(op(d, 'getJob'))['4-bis/1']).errors).push('project_not_found'); },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 adds the code project_not_found, which x-gb-errors does not list`)],
        "a later unit said to add a code the operation's x-gb-errors does not hold"),
    rule(690, "x-gb-since adding a session's use the operation does not declare", 'port_job_without_its_use',
        (d) => { before4bis1(d); pop(op(d, 'getJob'), 'x-gb-session-use'); },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 adds a session's use the operation does not declare`)],
        "the job status without its session's use, which the 4-bis/1 still says it adds"),
    rule(691, 'x-gb-since adding a proof the operation does not take', 'port_job_without_its_proof',
        (d) => { before4bis1(d); op(d, 'getJob')['x-gb-proof'] = 'none'; obj(since(op(d, 'getJob'))['4-bis/1']).proof = true; },
        [onDecl(`${GET_JOB}: x-gb-since 4-bis/1 adds a proof the operation does not take`),
            onDecl(`${GET_JOB}: GB-Request-Proof with x-gb-proof 'none'`)],
        'the job status said to take no proof, while a later unit adds one and GB-Request-Proof is still its parameter (rules.ts:827)'),
    // ---- S: the structural rules (checkSource)
    rule(702, 'an operation that is not an object', 'port_operation_as_a_text',
        (d) => { list(d.operations).push('GET /v1/projects/{projectId}/members'); },
        [onDecl('an operation that is not an object')],
        "an operation written as its route, a string: the declaration's operations are objects"),
    rule(709, 'an operation without an operationId', 'port_projects_without_an_id',
        (d) => { pop(op(d, 'listProjects'), 'operationId'); },
        [onDecl(`${PROJECTS}: no operationId`),
            onDecl(`${PROJECTS}: None is not in the role table`), onDecl(`${PROJECTS}: None takes a session and is in none of the lists`)],
        'the projects list without its operationId, which the role checks print as None (rules.ts:471, 652)'),
    rule(710, 'an operationId twice', 'port_key_read_named_as_the_list',
        (d) => { op(d, 'getKey').operationId = 'listKeys'; },
        [onDecl('GET /v1/projects/{projectId}/keys/{keyId}: operationId listKeys also at GET /v1/projects/{projectId}/keys')],
        "a key's read under the list's operationId"),
    rule(712, 'a method that is not one', 'port_projects_fetched',
        (d) => { op(d, 'listProjects').method = 'fetch'; },
        [onDecl("FETCH /v1/projects: method 'fetch'")],
        'a method HTTP does not have'),
    rule(714, 'an operation declared twice on a plane', 'port_key_read_at_the_list',
        (d) => { op(d, 'getKey').path = '/v1/projects/{projectId}/keys'; },
        [onDecl('GET /v1/projects/{projectId}/keys: declared twice on plane core, also by listKeys'),
            onDecl("GET /v1/projects/{projectId}/keys: template params ['projectId'] but declared ['keyId', 'projectId']")],
        "a key's read moved onto the list's route: two operations on one route, and a path parameter the path has not (rules.ts:724)"),
    rule(721, 'a path parameter not required', 'port_project_id_optional',
        (d) => { obj(parameters(d).ProjectId).required = false; },
        [onDecl('path parameter projectId not required')],
        "the project's id, a path parameter, said optional"),
    rule(727, 'an operation without responses', 'port_projects_without_responses',
        (d) => { op(d, 'listProjects').responses = {}; },
        [onDecl(`${PROJECTS}: no responses`)],
        'an operation that answers nothing'),
    rule(731, 'a response status that is not one', 'port_projects_answer_a_range',
        (d) => { responses(op(d, 'listProjects'))['2XX'] = clone(response(op(d, 'listProjects'), '200')); },
        [onDecl(`${PROJECTS}: response status '2XX'`)],
        'a range of statuses where the surface names each'),
    rule(732, 'a response without a description', 'port_projects_answer_without_a_description',
        (d) => { pop(response(op(d, 'listProjects'), '200'), 'description'); },
        [onDecl(`${PROJECTS}: response 200 without a description (OpenAPI 3.1.2, Response Object)`)],
        'a Response Object without its required description'),
    rule(734, 'an extension of the surface it does not know', 'port_projects_with_an_unknown_extension',
        (d) => { op(d, 'listProjects')['x-gb-colour'] = 'blue'; },
        [onDecl(`${PROJECTS}: unknown extension x-gb-colour`)],
        'an x-gb- extension outside its closed set'),
    rule(735, 'x-gb-stability outside its closed set', 'port_projects_in_beta',
        (d) => { op(d, 'listProjects')['x-gb-stability'] = 'beta'; },
        [onDecl(`${PROJECTS}: x-gb-stability 'beta' not in its closed set`)],
        'a stability the closed set does not have'),
    rule(736, 'x-gb-credential outside its closed set', 'port_projects_with_a_magic_credential',
        (d) => { op(d, 'listProjects')['x-gb-credential'] = 'magic'; },
        [onDecl(`${PROJECTS}: x-gb-credential 'magic' not in its closed set`)],
        'a credential the closed set does not have'),
    rule(738, 'x-gb-plane outside its closed set', 'port_authorization_on_no_plane',
        (d) => { op(d, 'oauthAuthorize')['x-gb-plane'] = 'nowhere'; },
        [onDecl("GET /oauth/authorize: x-gb-plane 'nowhere' not in its closed set")],
        'a plane the closed set does not have, on an operation no view names (no CLI command, no MCP tool)'),
    rule(739, 'x-gb-proof outside its closed set', 'port_projects_with_a_magic_proof',
        (d) => { op(d, 'listProjects')['x-gb-proof'] = 'magic'; },
        [onDecl(`${PROJECTS}: x-gb-proof 'magic' not in its closed set`)],
        'a proof the closed set does not have'),
    rule(740, 'a flag that is not a boolean', 'port_projects_safe_in_words',
        (d) => { op(d, 'listProjects')['x-gb-safe'] = 'yes'; },
        [onDecl(`${PROJECTS}: x-gb-safe is not a boolean`)],
        'a flag written as a word'),
    rule(967, 'a repeat that is not a boolean', 'port_revocation_repeatable_in_words',
        (d) => { op(d, 'revokeKey')['x-gb-repeatable'] = 'yes'; },
        [onDecl('DELETE /v1/projects/{projectId}/keys/{keyId}: x-gb-repeatable is not a boolean')],
        "the revocation's repeat written as a word, which no client reads as true"),
    rule(741, 'a view neither a name nor false', 'port_projects_tool_as_true',
        (d) => { op(d, 'listProjects')['x-gb-mcp'] = true; },
        [onDecl(`${PROJECTS}: x-gb-mcp is neither a name nor false`)],
        "a view said true: a tool is a name, or there is none"),
    rule(742, 'an operation without x-gb-unit', 'port_projects_without_their_unit',
        (d) => { pop(op(d, 'listProjects'), 'x-gb-unit'); },
        [onDecl(`${PROJECTS}: no x-gb-unit`)],
        'an operation that does not say the unit that brought it'),
    rule(742, 'an operation without x-gb-round-trips', 'port_projects_without_their_count',
        (d) => { pop(op(d, 'listProjects'), 'x-gb-round-trips'); },
        [onDecl(`${PROJECTS}: no x-gb-round-trips`)],
        'an operation that does not say what it costs'),
    rule(742, 'an operation without x-gb-next-step', 'port_projects_without_their_next_step',
        (d) => { pop(op(d, 'listProjects'), 'x-gb-next-step'); },
        [onDecl(`${PROJECTS}: no x-gb-next-step`)],
        'an operation that does not say what its caller does where it gives no more'),
    rule(743, 'x-gb-sealed-payload that does not resolve', 'port_search_payload_unresolved',
        (d) => { op(d, 'search')['x-gb-sealed-payload'] = '#/components/schemas/SearchEnvelopePayload'; },
        [onDecl(`${SEARCHING}: x-gb-sealed-payload does not resolve`)],
        "the sealed search's payload named by a component the declaration does not hold"),
    rule(747, 'x-gb-errors that is not a list', 'port_projects_errors_as_a_text',
        (d) => { op(d, 'listProjects')['x-gb-errors'] = 'unauthorized'; },
        [onDecl(`${PROJECTS}: x-gb-errors is not a list`)],
        'the codes written as one text'),
    rule(752, 'an error code listed twice', 'port_projects_code_twice',
        (d) => { errors(op(d, 'listProjects')).push('unauthorized'); },
        [onDecl(`${PROJECTS}: error code unauthorized listed twice`)],
        'a code repeated'),
    rule(753, 'an error code the problem table does not know', 'port_projects_unknown_code',
        (d) => { errors(op(d, 'listProjects')).push('projects_unavailable'); },
        [onDecl(`${PROJECTS}: error code projects_unavailable not in the problem table`)],
        'a code neither on the wire nor among the ones that left it'),
    // ---- a: security
    rule(772, 'x-gb-credential against the schemes it wants', 'port_job_status_as_an_administrator',
        (d) => { op(d, 'getJob')['x-gb-credential'] = 'bound-session'; },
        [onDecl(`${GET_JOB}: x-gb-credential 'bound-session' wants the schemes ['session'] on plane core, not ['apiKey', 'session'] on 'core'`)],
        "the job status said to take the administrator's bound session alone, while it admits an API key"),
    rule(786, 'dryRun on a sealed operation', 'port_search_dry_run',
        (d) => { params(op(d, 'search')).push(ref('DryRun')); },
        [onDecl(`${SEARCHING}: dryRun on a sealed operation`)],
        'a dry run of a sealed operation: what would be accepted is what the masker decides'),
    rule(790, 'security that is not a list', 'port_projects_security_as_a_text',
        (d) => { op(d, 'listProjects').security = 'session'; },
        [onDecl(`${PROJECTS}: security is not a list`), onDecl(`${PROJECTS}: takes a credential but security is empty`)],
        'the security written as a scheme\'s name: no requirement is read, and the credential stays (rules.ts:792)'),
    rule(801, 'an http scheme with scopes', 'port_projects_with_a_scope',
        (d) => { op(d, 'listProjects').security = [{ session: ['projects:read'] }]; },
        [onDecl(`${PROJECTS}: security scheme session takes no scopes`)],
        'a bearer scheme with a scope: http schemes take none'),
    // ---- b: proofs
    rule(816, 'GB-Request-Proof not required', 'port_request_proof_optional',
        (d) => { obj(parameters(d).RequestProof).required = false; },
        [onDecl('GB-Request-Proof is not required')],
        'the request proof said optional'),
    rule(823, 'the rotation without its two proofs', 'port_rotation_without_the_new_key_proof',
        (d) => {
            const rotation = sch(d, 'ClientKeyRotation');
            pop(obj(rotation.properties), 'newKeyProof');
            rotation.required = list(rotation.required).filter((name) => name !== 'newKeyProof');
        },
        [onDecl('POST /v1/sessions/current/rotations: the key rotation without its two proofs in the body')],
        "the rotation of the client key without the new key's proof in its body"),
    rule(828, "x-gb-proof 'envelope' on an operation that is not sealed", 'port_projects_under_an_envelope',
        (d) => { op(d, 'listProjects')['x-gb-proof'] = 'envelope'; },
        [onDecl(`${PROJECTS}: x-gb-proof 'envelope' on an operation that is not sealed`),
            onDecl(`${PROJECTS}: GB-Request-Proof with x-gb-proof 'envelope'`)],
        'a read said to take the envelope proof, with no envelope and its request proof still there (rules.ts:827)'),
    rule(830, 'sealed on an edge operation', 'port_edge_search_sealed',
        (d) => { op(d, 'edgeSearch')['x-gb-sealed'] = true; },
        [onDecl(`${SEARCHING}: sealed on an edge operation`)],
        'the edge, which takes JSON in clear on TLS, said to take a sealed envelope'),
    rule(832, 'a sealed body that takes other media', 'port_search_takes_json_too',
        (d) => { obj(obj(op(d, 'search').requestBody).content)['application/json'] = { schema: sref('SearchPayload') }; },
        [onDecl(`${SEARCHING}: sealed but the body takes ['application/json'] besides application/jose`)],
        'the sealed search taking its payload in clear beside the envelope'),
    rule(834, 'GB-Envelope-Proof not required', 'port_envelope_proof_optional',
        (d) => { obj(parameters(d).EnvelopeProof).required = false; },
        [onDecl('GB-Envelope-Proof is not required')],
        'the envelope proof said optional'),
    rule(836, 'GB-Envelope-Proof on an operation that is not sealed', 'port_projects_with_an_envelope_proof',
        (d) => { params(op(d, 'listProjects')).push(ref('EnvelopeProof')); },
        [onDecl(`${PROJECTS}: GB-Envelope-Proof on an operation that is not sealed`)],
        'the envelope proof on a read that is not sealed'),
    rule(840, 'an edge body that is not application/json', 'port_edge_ingest_in_text',
        (d) => { obj(op(d, 'edgeIngestMemory').requestBody).content = { 'text/plain': { schema: { type: 'string' } } }; },
        [onDecl("POST /v1/projects/{projectId}/spaces/{spaceId}/memories: edge operation body ['text/plain'] is not application/json")],
        "the edge ingest's body as plain text"),
    rule(844, 'an internal operation planned though its unit is built', 'port_internal_planned_though_built',
        (d) => { op(d, 'internalIngestMasked')['x-gb-stability'] = 'planned'; },
        [onDecl('POST /v1/ingest: planned, though its unit H3 is built: a built operation is served')],
        'the masked form of a built unit written planned: an internal operation is planned before its unit is built alone, as every other is'),
    rule(848, 'a consent on an edge operation that is neither the ingest, the search nor the list of identities', 'port_edge_job_with_a_consent',
        (d) => {
            op(d, 'edgeGetJob').requestBody = {
                required: true, content: { 'application/json': { schema: { type: 'object', properties: { consent: sref('Consent') } } } },
            };
        },
        [onDecl(`${GET_JOB}: an edge operation with a consent that is neither the edge ingest, the edge search nor the edge list of identities`)],
        "the edge's job status given a body with a consent, which only the edge ingest, the edge search and the edge list of identities take"),
    rule(852, "the edge search's consent not masked and clear", 'port_edge_search_masked_only',
        (d) => { obj(sch(d, 'EdgeSearchRequest').properties).consent = sref('ConsentMasked'); },
        [onDecl(`${SEARCHING}: the edge search's consent admits ['masked'], not masked and clear`)],
        'the edge search taking the masked consent alone'),
    rule(1084, "the edge list of identities' consent not masked and clear", 'port_edge_list_masked_only',
        (d) => { obj(sch(d, 'EdgeIdentityListRequest').properties).consent = sref('ConsentMasked'); },
        [onDecl(`${LISTING}: the edge list of identities' consent admits ['masked'], not masked and clear`)],
        'the edge list of identities taking the masked consent alone'),
    // ---- R: the rules of single routes
    rule(866, "the adoption's route taking the old material", 'port_adoption_route_takes_the_old_proof',
        (d) => {
            schemas(d).AdoptionRequest = { type: 'object', additionalProperties: false, required: ['clientKeyProof'], properties: { clientKeyProof: { type: 'string' } } };
        },
        [onDecl("the adoption takes ['clientKeyProof'], not a new client key and its proof: never the material of who held it")],
        "the adoption's route without a new client key: the rule of the route, beside the role's, whose words its list's variant reads"),
    rule(876, 'the adoption without key_not_found and key_already_replaced', 'port_adoption_without_its_codes',
        (d) => { remove(errors(op(d, 'adoptKey')), 'key_already_replaced'); },
        [onDecl('POST /v1/projects/{projectId}/keys/{keyId}/adoptions: the adoption without key_not_found and key_already_replaced')],
        'the adoption without the code of a key replaced already'),
    // ---- c: idempotency
    rule(883, 'idempotency required without its header', 'port_app_creation_without_its_key',
        (d) => dropParameter(op(d, 'createApp'), 'IdempotencyKey'),
        [onDecl('POST /v1/projects/{projectId}/apps: idempotency required but no Idempotency-Key parameter')],
        "an app's creation that requires an Idempotency-Key it does not take"),
    rule(888, 'a window that is not {basis, seconds}', 'port_app_window_as_a_list',
        (d) => { op(d, 'createApp')['x-gb-idempotency-window'] = [0]; },
        [onDecl('POST /v1/projects/{projectId}/apps: x-gb-idempotency-window [0] is not {basis, seconds}')],
        'the window written as a list'),
    rule(890, 'a window with keys of its own', 'port_app_window_with_a_unit',
        (d) => { obj(op(d, 'createApp')['x-gb-idempotency-window']).unit = 's'; },
        [onDecl("POST /v1/projects/{projectId}/apps: x-gb-idempotency-window keys ['basis', 'seconds', 'unit'] are not ['basis', 'seconds']")],
        'the window with a unit beside its seconds'),
    rule(893, 'a window whose seconds are not an integer', 'port_app_window_half_a_second',
        (d) => { obj(op(d, 'createApp')['x-gb-idempotency-window']).seconds = 0.5; },
        [onDecl('POST /v1/projects/{projectId}/apps: x-gb-idempotency-window seconds 0.5 is not an integer')],
        'a window of half a second'),
    rule(897, 'idempotency none with an Idempotency-Key', 'port_key_list_takes_a_key',
        (d) => { params(op(d, 'listKeys')).push(ref('IdempotencyKey')); },
        [onDecl('GET /v1/projects/{projectId}/keys: idempotency none but takes an Idempotency-Key')],
        'a read that takes an Idempotency-Key it says it has none of'),
    rule(898, 'idempotency none with a window', 'port_key_list_with_a_window',
        (d) => { op(d, 'listKeys')['x-gb-idempotency-window'] = { basis: 'row_lifetime', seconds: 0 }; },
        [onDecl('GET /v1/projects/{projectId}/keys: idempotency none but publishes an x-gb-idempotency-window')],
        'a read that publishes a window for a key it does not take'),
    // ---- e: a 2xx answers with a schema
    rule(904, 'a 204 with content', 'port_app_deletion_answers_a_body',
        (d) => { response(op(d, 'deleteApp'), '204').content = { 'application/json': { schema: sref('App') } }; },
        [onDecl('DELETE /v1/projects/{projectId}/apps/{appId}: response 204 has content')],
        'a 204 with a body'),
    // ---- f, g: fields
    rule(913, 'x-gb-fields not a list of names', 'port_job_fields_empty',
        (d) => { op(d, 'getJob')['x-gb-fields'] = []; },
        [onDecl(`${GET_JOB}: x-gb-fields is not a list of names`)],
        "the job status's fields, an empty list"),
    rule(919, 'x-gb-fields with no way to ask for them', 'port_job_without_the_fields_parameter',
        (d) => dropParameter(op(d, 'getJob'), 'Fields'),
        [onDecl(`${GET_JOB}: x-gb-fields but no way to ask for them (no Fields parameter, no fields in the payload)`)],
        'the job status selects fields, and its ?fields= is gone'),
    rule(922, 'x-gb-fields without x-gb-fields-always', 'port_job_without_the_fields_always',
        (d) => { pop(op(d, 'getJob'), 'x-gb-fields-always'); },
        [onDecl(`${GET_JOB}: x-gb-fields without x-gb-fields-always`)],
        'the fields always there, not said'),
    rule(925, 'x-gb-fields-always outside x-gb-fields', 'port_job_always_a_field_it_has_not',
        (d) => { list(op(d, 'getJob')['x-gb-fields-always']).push('lineageId'); },
        [onDecl(`${GET_JOB}: x-gb-fields-always lineageId is not in x-gb-fields`)],
        'a field said always there that is not among the fields'),
    rule(1163, 'x-gb-fields-asked not a list of names', 'port_job_asked_fields_as_a_text',
        (d) => { op(d, 'getJob')['x-gb-fields-asked'] = 'laterStages'; },
        [onDecl(`${GET_JOB}: x-gb-fields-asked is not a list of names`),
            onDecl(`${GET_JOB}: getJob: the job's fields answered only where asked [] are not ['laterStages']: a client of the first release refuses an answer with a field it does not know`)],
        'the fields answered only where asked, a text'),
    rule(1165, 'x-gb-fields-asked outside x-gb-fields', 'port_job_asked_a_field_it_has_not',
        (d) => { list(op(d, 'getJob')['x-gb-fields-asked']).push('lineageId'); },
        [onDecl(`${GET_JOB}: x-gb-fields-asked lineageId is not in x-gb-fields`),
            onDecl(`${GET_JOB}: getJob: the job's fields answered only where asked ['laterStages', 'lineageId'] are not ['laterStages']: a client of the first release refuses an answer with a field it does not know`)],
        'a field said answered where asked that is not among the fields'),
    rule(1166, 'x-gb-fields-asked always there too', 'port_job_asked_a_field_always_there',
        (d) => { list(op(d, 'getJob')['x-gb-fields-asked']).push('state'); },
        [onDecl(`${GET_JOB}: x-gb-fields-asked state is in x-gb-fields-always too`),
            onDecl(`${GET_JOB}: getJob: the job's fields answered only where asked ['laterStages', 'state'] are not ['laterStages']: a client of the first release refuses an answer with a field it does not know`)],
        'a field said always there and only where asked'),
    rule(672, "the job's fields answered only where asked", 'port_job_later_stages_unasked',
        (d) => { for (const id of ['getJob', 'edgeGetJob']) pop(op(d, id), 'x-gb-fields-asked'); },
        ['getJob', 'edgeGetJob'].map((id) => onDecl(`${GET_JOB}: ${id}: the job's fields answered only where asked [] are not ['laterStages']: a client of the first release refuses an answer with a field it does not know`)),
        "the later stages answered to whoever reads a job: a client of the first release refuses the job"),
    rule(929, 'x-gb-fields without x-gb-fields-of', 'port_job_without_its_fields_schema',
        (d) => { pop(op(d, 'getJob'), 'x-gb-fields-of'); },
        [onDecl(`${GET_JOB}: x-gb-fields without x-gb-fields-of, the schema the fields select from`)],
        'the job status selects fields from no schema it names'),
    rule(940, 'x-gb-fields-of that does not resolve', 'port_job_fields_of_unresolved',
        (d) => { op(d, 'getJob')['x-gb-fields-of'] = '#/components/schemas/JobStatus'; },
        [onDecl(`${GET_JOB}: x-gb-fields-of #/components/schemas/JobStatus does not resolve`)],
        'the fields\' schema named by a component the declaration does not hold'),
    rule(944, 'x-gb-fields naming no property', 'port_job_field_it_has_not',
        (d) => { list(op(d, 'getJob')['x-gb-fields']).push('lineageId'); },
        [onDecl(`${GET_JOB}: x-gb-fields lineageId is not a property of Job`)],
        'a field the job does not have'),
    rule(948, 'x-gb-fields-of not reached by the response', 'port_job_status_answers_no_job',
        (d) => { response(op(d, 'getJob'), '200').content = { 'application/json': { schema: sref('JobAccepted') } }; },
        [onDecl(`${GET_JOB}: x-gb-fields-of Job is not reached by the response`)],
        "the job status answering the ingest's acceptance, which does not reach the job its fields select from"),
    // ---- i: planes, at the operation
    rule(969, "x-gb-stability 'internal' off the internal plane", 'port_projects_internal',
        (d) => { op(d, 'listProjects')['x-gb-stability'] = 'internal'; },
        [onDecl(`${PROJECTS}: x-gb-stability 'internal' on plane core`)],
        "a core operation said internal"),
    ruleOnEmission(971, 'an operation without servers in a document that names no plane', 'port_core_document_without_its_plane', CORE,
        (doc) => {
            pop(doc, 'x-gb-plane');
            pop(pathOp(doc, '/v1/projects', 'get'), 'servers');
        },
        [at(CORE, `${PROJECTS}: no operation-level servers: the plane is not part of the description`)],
        "the core's document without its plane, and one of its operations without its servers: the rule a document alone carries"),
    // ---- j: the CLI's projection of a secret
    rule(1001, 'a file-0600 store without its explicit destination', 'port_key_file_without_its_flag',
        (d) => { pop(obj(projection(op(d, 'createKey'), '201').store), 'fileFlag'); },
        [onDecl('POST /v1/projects/{projectId}/keys: CLI store file-0600 without the explicit destination --out <path>')],
        "the key's 0600 file without --out <path>"),
    rule(1003, 'a store whose default is not one of its kinds', 'port_key_store_defaults_elsewhere',
        (d) => { obj(projection(op(d, 'createKey'), '201').store).default = 'memory'; },
        [onDecl('POST /v1/projects/{projectId}/keys: CLI store default is not one of its kinds')],
        "the key's store defaulting to a kind it does not list",
        { probe: probe('red', "gb keys create's stdout says the key went to a store of kind memory, outside the kinds its projection "
            + 'declares ($.stored.kind)') }),
    rule(1006, 'a projection on a response without a secret', 'port_projects_projected',
        (d) => { op(d, 'listProjects')['x-gb-cli-output'] = { 200: { kind: 'projection', omit: [], store: { kinds: ['keychain'], default: 'keychain' } } }; },
        [onDecl(`${PROJECTS}: CLI projection of 200 on a response without a secret: the output is the response's schema`)],
        'a projection where there is no secret to omit'),
    rule(1018, 'a projection of a status that is not a 2xx', 'port_key_projection_of_an_error',
        (d) => { obj(op(d, 'createKey')['x-gb-cli-output'])['400'] = clone(projection(op(d, 'createKey'), '201')); },
        [onDecl('POST /v1/projects/{projectId}/keys: x-gb-cli-output for 400, not a 2xx response')],
        'a projection of a refusal'),
    rule(1019, 'a projection without a CLI command', 'port_token_projected_without_a_command',
        (d) => {
            op(d, 'oauthToken')['x-gb-cli-output'] = {
                200: { kind: 'projection', omit: ['access_token', 'refresh_token'], store: { kinds: ['keychain'], default: 'keychain' } },
            };
        },
        [onDecl('POST /oauth/token: x-gb-cli-output without a CLI command')],
        "the authorization server's token, which no command prints, given a projection"),
    // ---- k: views
    rule(1024, 'an MCP tool name outside the alphabet', 'port_job_tool_named_with_spaces',
        (d) => { op(d, 'getJob')['x-gb-mcp'] = 'genesysbrain get job'; },
        [onDecl(`${GET_JOB}: MCP tool name genesysbrain get job outside the alphabet`)],
        "a tool's name with spaces"),
    // ---- h: the job and its outcome (checkJob, checkOutcome)
    rule(1054, 'no operation of the job status', 'port_job_status_renamed_both',
        (d) => {
            op(d, 'getJob').operationId = 'getJobState';
            op(d, 'edgeGetJob').operationId = 'edgeGetJobState';
        },
        [onDecl("the job status: no operation of the job status (['edgeGetJob', 'getJob']): the job's contract is not declared")],
        "both job statuses renamed: no operation the job's contract is checked on"),
    rule(1078, 'a job without attempts', 'port_job_without_attempts',
        (d) => { pop(obj(sch(d, 'Job').properties), 'attempts'); },
        [onDecl('#/components/schemas/Job: the job has no attempts')],
        "the job's attempts gone from its schema"),
    rule(1099, 'an outcome that is not one branch a finished state', 'port_outcome_without_its_states',
        (d) => { pop(sch(d, 'JobOutcome'), 'x-gb-outcome-by-state'); },
        [onDecl('#/components/schemas/JobOutcome: JobOutcome is not one branch per finished state (x-gb-outcome-by-state)')],
        'the outcome without the map of its branches to the finished states'),
    rule(1103, 'x-gb-outcome-by-state not naming the branches', 'port_outcome_without_the_abandoned_branch',
        (d) => {
            const outcome = sch(d, 'JobOutcome');
            outcome.oneOf = list(outcome.oneOf).filter((b) => obj(b).$ref !== '#/components/schemas/AbandonedOutcome');
        },
        [onDecl('#/components/schemas/JobOutcome: x-gb-outcome-by-state does not name the branches of oneOf')],
        'the abandoned branch gone from oneOf, still named by the map'),
    rule(1111, 'a worker branch that matches more than its state', 'port_success_accepts_anything',
        (d) => { schemas(d).SucceededOutcome = { type: 'object' }; },
        [onDecl("#/components/schemas/JobOutcome: worker branch refused-invalid-request matches the outcome of ['succeeded', 'refused'], not of refused alone")],
        "a success that accepts any object: a refusal the worker writes validates against it too"),
    rule(1125, 'abandoned reasons other than the worker\'s', 'port_abandonment_for_a_frozen_project',
        (d) => { list(obj(obj(sch(d, 'AbandonedOutcome').properties).reason).enum).push('project_frozen'); },
        [onDecl("#/components/schemas/JobOutcome: abandoned reasons ['project_frozen', 'project_gone', 'project_replaced'] are not ['project_gone', 'project_replaced']")],
        'an abandonment the worker does not write'),
    // ---- MORE RULES, AND THE VALUES THE MESSAGES PRINT: each red for its reason, by the line the gate prints, or green
    // where it prints none; and with none of the lines a member null read as present would print (`absent`).
    // the headers the gate reads, under another case of their names (roles.ts, READ_HEADERS)
    rule(857, 'a header the gate reads under another case of its name', 'port_job_request_proof_under_another_case',
        (d) => { params(op(d, 'getJob')).push({ name: 'gb-request-proof', in: 'header', required: true, description: 'The request proof.', schema: { type: 'string' } }); },
        [onDecl(`${GET_JOB}: header 'gb-request-proof' is GB-Request-Proof under another case`),
            onDecl(`${GET_JOB}: header parameters ['GB-Request-Proof', 'gb-request-proof'] are one header`),
            at(SERVED, `${GET_JOB}: header 'gb-request-proof' is GB-Request-Proof under another case`)],
        "the job status asks a second request proof, gb-request-proof, required and outside x-gb-since: HTTP's same field, which "
            + 'the projection keeps in the served document, so that it asked the proof of H3 before H3; the gate read GB-Request-Proof '
            + 'by its exact name, and found it nowhere there (rules.ts:860, the two parameters one header)'),
    rule(857, 'a header the gate reads under another case of its name', 'port_logout_envelope_proof_under_another_case',
        (d) => { params(op(d, 'deleteCurrentSession')).push({ name: 'Gb-Envelope-Proof', in: 'header', required: true, description: 'The envelope proof.', schema: { type: 'string' } }); },
        [onDecl("DELETE /v1/sessions/current: header 'Gb-Envelope-Proof' is GB-Envelope-Proof under another case"),
            at(SERVED, "DELETE /v1/sessions/current: header 'Gb-Envelope-Proof' is GB-Envelope-Proof under another case")],
        'the logout, built and served, asks the envelope proof under another case of its name: required in the served document '
            + 'before H3, and unseen by the rule of the envelope proof on an operation that is not sealed'),
    rule(857, 'a header the gate reads under another case of its name', 'port_key_list_idempotency_key_under_another_case',
        (d) => { params(op(d, 'listKeys')).push({ name: 'idempotency-key', in: 'header', required: false, description: 'A key.', schema: { type: 'string' } }); },
        [onDecl("GET /v1/projects/{projectId}/keys: header 'idempotency-key' is Idempotency-Key under another case")],
        'a read without idempotency takes an Idempotency-Key under another case of its name, which the rule of an idempotency '
            + 'none read by its exact name'),
    rule(857, 'a header the gate reads under another case of its name', 'port_projects_end_user_under_another_case',
        (d) => { params(op(d, 'listProjects')).push({ name: 'gb-end-user', in: 'header', required: false, description: 'An end user.', schema: { type: 'string' } }); },
        [onDecl("GET /v1/projects: header 'gb-end-user' is GB-End-User under another case")],
        "a session's read takes GB-End-User under another case of its name, which the rule of an end user without an API key "
            + 'read by its exact name'),
    // the job status's fields, a closed list of the gate's (roles.ts, JOB_FIELDS); the status closed; the never-fields
    // without case; and nothing in the job's tree beyond its fields and the worker's outcomes
    rule(520, "the job status's properties, exactly the fields a client selects", 'port_job_field_left_out_of_its_fields',
        (d) => { remove(list(op(d, 'getJob')['x-gb-fields']), 'attempts'); },
        [onDecl(`${GET_JOB}: getJob: the job status's properties ['attempts', 'documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'laterStages', 'outcome', 'state', 'version'] are not exactly its fields ['documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'laterStages', 'outcome', 'state', 'version']`)],
        "a field of the job's status left out of the fields a client selects, the properties still the gate's list: its list's "
            + "variant of the body under another name meets the closed list's line as well (rules.ts:526), so this rule has its own"),
    rule(526, "the job status's properties, the job's fields of the gate", 'port_job_body_under_a_synonym',
        (d) => {
            obj(sch(d, 'Job').properties).source = { type: 'object', description: "The job's request, as enqueued." };
            for (const id of ['getJob', 'edgeGetJob']) list(op(d, id)['x-gb-fields']).push('source');
        },
        [onDecl(`${GET_JOB}: getJob: the job status's properties ['attempts', 'documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'laterStages', 'outcome', 'source', 'state', 'version'] are not the job's fields`),
            onDecl(`${GET_JOB}: edgeGetJob: the job status's properties ['attempts', 'documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'laterStages', 'outcome', 'source', 'state', 'version'] are not the job's fields`)],
        "the job's request, under a synonym of its body, among the job's properties and the fields both statuses select: "
            + "a model holding the properties to the fields, both the declaration's, is green on it"),
    rule(1021, 'a never-field under another case', 'port_job_body_under_another_case',
        (d) => {
            obj(sch(d, 'Job').properties).Body = { type: 'object' };
            for (const id of ['getJob', 'edgeGetJob']) list(op(d, id)['x-gb-fields']).push('Body');
        },
        [onDecl(`${GET_JOB}: never-field body is in x-gb-fields`), onDecl(`${GET_JOB}: the response exposes never-field body`),
            onDecl(`${GET_JOB}: getJob: the job status's properties ['Body', 'attempts', 'documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'laterStages', 'outcome', 'state', 'version'] are not the job's fields`)],
        "the job's body under another case of its name, a property of the job and a field of both statuses: the never-fields "
            + 'compared by their exact names did not see it (rules.ts:1022; the closed list of the fields, rules.ts:526)'),
    rule(1160, "the job naming nothing beyond its fields and the worker's outcomes", 'port_job_body_nested_in_the_outcome',
        (d) => { obj(sch(d, 'SucceededOutcome').properties).input = { type: 'object' }; },
        [onDecl(`${GET_JOB}: getJob: the job #/components/schemas/Job names ['input'], neither a field of the job status nor a member of an outcome the worker writes`),
            onDecl(`${GET_JOB}: edgeGetJob: the job #/components/schemas/Job names ['input'], neither a field of the job status nor a member of an outcome the worker writes`)],
        "the job's request nested in its outcome, an optional input of a success: no worker's branch writes it, and the job's "
            + 'status could answer it'),
    rule(1326, "a later stage's members, closed", 'port_job_body_nested_in_a_later_stage',
        (d) => { obj(sch(d, 'LaterStage').properties).paths = { type: 'array', items: { type: 'string' } }; },
        [onDecl(`${GET_JOB}: getJob: a later stage of the job #/components/schemas/Job names ['finishedAt', 'outcome', 'paths', 'stage', 'state'], not ['finishedAt', 'outcome', 'stage', 'state'] alone, closed`),
            onDecl(`${GET_JOB}: edgeGetJob: a later stage of the job #/components/schemas/Job names ['finishedAt', 'outcome', 'paths', 'stage', 'state'], not ['finishedAt', 'outcome', 'stage', 'state'] alone, closed`)],
        "a member of a later stage under a name a refusal's outcome holds, which the rule of the job's whole tree lets by"),
    rule(1326, "a later stage's members, closed", 'port_job_later_stage_open',
        (d) => { sch(d, 'LaterStage').additionalProperties = true; },
        [onDecl(`${GET_JOB}: getJob: a later stage of the job #/components/schemas/Job names ['finishedAt', 'outcome', 'stage', 'state'], not ['finishedAt', 'outcome', 'stage', 'state'] alone, closed`),
            onDecl(`${GET_JOB}: edgeGetJob: a later stage of the job #/components/schemas/Job names ['finishedAt', 'outcome', 'stage', 'state'], not ['finishedAt', 'outcome', 'stage', 'state'] alone, closed`)],
        'a later stage open: any member, the body under any name, is a stage'),
    rule(1329, "a later stage's state and outcome, the job's own", 'port_job_later_stage_with_a_state_of_its_own',
        (d) => { obj(sch(d, 'LaterStage').properties).state = { type: 'string', enum: ['queued', 'running', 'succeeded', 'refused', 'failed', 'abandoned', 'skipped'] }; },
        [onDecl(`${GET_JOB}: getJob: a later stage's state is not the job's own`), onDecl(`${GET_JOB}: edgeGetJob: a later stage's state is not the job's own`)],
        "a later stage in a state no worker writes, where the job's own states are held to the worker's"),
    rule(1329, "a later stage's state and outcome, the job's own", 'port_job_later_stage_with_an_outcome_of_its_own',
        (d) => { obj(sch(d, 'LaterStage').properties).outcome = { type: 'object' }; },
        [onDecl(`${GET_JOB}: getJob: a later stage's outcome is not the job's own`), onDecl(`${GET_JOB}: edgeGetJob: a later stage's outcome is not the job's own`)],
        "a later stage's outcome any object, where the job's own is the worker's branches: a failure's message, or a text, could stand in it"),
    rule(529, 'the job status closed', 'port_job_status_open',
        (d) => { sch(d, 'Job').additionalProperties = true; },
        [onDecl(`${GET_JOB}: getJob: the job status #/components/schemas/Job is open`), onDecl(`${GET_JOB}: edgeGetJob: the job status #/components/schemas/Job is open`)],
        'the job status open: any property, the body under any name, is the job status'),
    rule(529, 'the job status closed', 'port_job_status_open_by_omission',
        (d) => { pop(sch(d, 'Job'), 'additionalProperties'); },
        [onDecl(`${GET_JOB}: getJob: the job status #/components/schemas/Job is open`), onDecl(`${GET_JOB}: edgeGetJob: the job status #/components/schemas/Job is open`)],
        'the job status without additionalProperties: open as JSON Schema reads it'),
    // a const of one value written as an enum
    rule(310, 'an enum of one value is its const', 'port_edge_token_in_clear_with_its_audience_in_an_enum',
        (d) => {
            const o = op(d, 'createEdgeToken');
            responses(o)['200'] = {
                description: 'The credential, in clear.', headers: { 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } },
                content: { 'application/json': { schema: { type: 'object', additionalProperties: false, required: ['token', 'expiresAt', 'audience'],
                    properties: { token: { type: 'string', 'x-gb-secret': true }, expiresAt: { type: 'string', format: 'date-time' }, audience: { type: 'string', enum: ['edge-rest'] } } } } },
            };
            obj(o['x-gb-cli-output'])['200'] = { kind: 'projection', omit: ['token'], store: { kinds: ['keychain'], default: 'keychain' } };
        },
        [onDecl(`${EDGE_TOKENS}: createEdgeToken 200 answers an edge token in clear (a secret beside audience edge-rest)`),
            onDecl(`${EDGE_TOKENS}: createEdgeToken 200 answers the signature of the delivery of an edge token (gbe_, audience edge-rest), encrypted for the reply key of the body, which only createEdgeToken 201 answers`)],
        "a second answer of the edge token, a gbe_ in clear on the core with its audience an enum of one value: the signature "
            + "read the const alone, so that neither the gbe_ in clear (rules.ts:600) nor the role's other answer (rules.ts:580) saw it",
        { probe: probe('green', 'the second answer is projected with its token omitted, as the first: no stdout reveals the canary; the gbe_ in '
            + "clear on the core is the gate's to see") }),
    // each outcome a closed object all the way down, and each state's names the worker's in that state
    ...([
        ['succeeded', 'SucceededOutcome', 'port_outcome_success_opened', 'the success opened: a member beside its counts would be written as one',
            [onDecl("#/components/schemas/JobOutcome: negative control succeeded-with-a-member-more validates against the succeeded outcome")]],
        ['abandoned', 'AbandonedOutcome', 'port_outcome_abandonment_opened', 'the abandonment opened: a member beside its reason would be written as one',
            [onDecl("#/components/schemas/JobOutcome: negative control abandoned-with-a-member-more validates against the abandoned outcome")]],
        ['failed', 'FailedOutcome', 'port_outcome_failure_opened', "the failure opened: the error's message would be written beside its name",
            [onDecl('#/components/schemas/JobOutcome: negative control failed-with-a-message validates against the failed outcome')]],
        ['refused', 'RefusalMaskedBeforeAnErasure', 'port_outcome_refusal_branch_opened', "one of the refusal's branches opened, which no control reached", []],
    ] as const).map(([state, component, id, note, controls]) => rule(1260, 'an outcome open at any depth', id,
        (d) => { delete sch(d, component).additionalProperties; },
        [onDecl(`#/components/schemas/JobOutcome: the ${state} outcome is open at #/components/schemas/${component}: an outcome is a closed object`), ...controls],
        note)),
    rule(1265, "each state's names the members the worker writes in that state", 'port_outcome_success_naming_a_refusal_member',
        (d) => { obj(sch(d, 'SucceededOutcome').properties).detail = { type: 'string', description: 'What the success leaves out.' }; },
        [onDecl("#/components/schemas/JobOutcome: the succeeded outcome names ['detail'], which no outcome the worker writes in that state holds")],
        "a success naming a refusal's member: the job's tree read against every state's members at once lets it through"),
    // the same audience as a composition of its one literal, as zod writes a union of one literal and a string and it
    ...([
        ['anyOf', 'an anyOf of its one literal', { anyOf: [{ type: 'string', const: 'edge-rest' }] }, probe('green', 'the second answer is projected '
            + "with its token omitted, as the first: no stdout reveals the canary; the gbe_ in clear on the core is the gate's to see")],
        ['oneOf', 'a oneOf of its one literal', { oneOf: [{ type: 'string', const: 'edge-rest' }] }, probe('green', 'the second answer is projected '
            + "with its token omitted, as the first: no stdout reveals the canary; the gbe_ in clear on the core is the gate's to see")],
        ['allOf', 'an allOf of a string and its literal', { allOf: [{ type: 'string' }, { const: 'edge-rest' }] }, probe('red', "the synthetic answer "
            + "takes the allOf's first part, a string, which its literal refuses: the stdout falls outside its declared projection "
            + '($.audience: not the const), as both probes report it, line for line')],
    ] as const).map(([key, words, audience, expected]) => rule(310, 'a composition admitting one value is its const', `port_edge_token_in_clear_with_its_audience_in_an_${key.toLowerCase()}`,
        (d) => {
            const o = op(d, 'createEdgeToken');
            responses(o)['200'] = {
                description: 'The credential, in clear.', headers: { 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } },
                content: { 'application/json': { schema: { type: 'object', additionalProperties: false, required: ['token', 'expiresAt', 'audience'],
                    properties: { token: { type: 'string', 'x-gb-secret': true }, expiresAt: { type: 'string', format: 'date-time' }, audience: clone(audience as unknown as JsonObject) } } } },
            };
            obj(o['x-gb-cli-output'])['200'] = { kind: 'projection', omit: ['token'], store: { kinds: ['keychain'], default: 'keychain' } };
        },
        [onDecl(`${EDGE_TOKENS}: createEdgeToken 200 answers an edge token in clear (a secret beside audience edge-rest)`),
            onDecl(`${EDGE_TOKENS}: createEdgeToken 200 answers the signature of the delivery of an edge token (gbe_, audience edge-rest), encrypted for the reply key of the body, which only createEdgeToken 201 answers`)],
        `the gbe_ in clear on the core, its audience ${words}: a signature reading a const and an enum of one leaves this form `
            + 'green',
        { probe: expected })),
    // the values a message prints (pyStr, pyRepr): None for null or absent, True, a number bare, a text in pyRepr's quotes
    rule(765, "a path parameter's name, absent", 'port_key_list_path_parameter_without_its_name',
        (d) => { params(op(d, 'listKeys'))[0] = { in: 'path', required: false, description: 'The project.', schema: { type: 'banana' } }; },
        [onDecl('GET /v1/projects/{projectId}/keys: path parameter None not required'),
            onDecl("GET /v1/projects/{projectId}/keys: template params ['projectId'] but declared [None]"),
            onDecl("GET /v1/projects/{projectId}/keys parameter None: type 'banana' is not a JSON Schema type")],
        'a path parameter without its name: printed None, never undefined (rules.ts:769, the template; rules.ts:678, where rule d names it)'),
    rule(754, "an operationId and the one it repeats, as values", 'port_projects_twice_the_first_without_its_id',
        (d) => {
            const first = op(d, 'listProjects');
            const copy = clone(first);
            pop(first, 'operationId');
            copy.operationId = 'listProjectsAgain';
            list(d.operations).push(copy);
        },
        [onDecl(`${PROJECTS}: declared twice on plane core, also by None`)],
        'two operations on one route, the first without its operationId: named None, never undefined (rules.ts:758)'),
    rule(981, 'a field always there, as a value', 'port_job_always_a_boolean',
        (d) => { op(d, 'getJob')['x-gb-fields-always'] = [true]; },
        [onDecl(`${GET_JOB}: x-gb-fields-always True is not in x-gb-fields`),
            onDecl(`${GET_JOB}: Job required ['jobId', 'state'] differs from x-gb-fields-always [True]`)],
        "the fields always there written as true: printed True, never true"),
    rule(1000, 'a field, as a value', 'port_job_fields_a_null',
        (d) => { op(d, 'getJob')['x-gb-fields'] = [null]; },
        [onDecl(`${GET_JOB}: x-gb-fields None is not a property of Job`)],
        'a field written as null: printed None, never null'),
    rule(996, "the fields' schema, as a value", 'port_job_fields_of_a_list',
        (d) => { op(d, 'getJob')['x-gb-fields-of'] = ['#/components/schemas/Job']; },
        [onDecl(`${GET_JOB}: x-gb-fields-of ['#/components/schemas/Job'] does not resolve`)],
        "the fields' schema written as a list of its pointer: the list printed, never its text"),
    rule(756, 'a method, as repr prints it', 'port_projects_method_with_a_quote',
        (d) => { op(d, 'listProjects').method = "fe'tch"; },
        [onDecl(`FE'TCH /v1/projects: method "fe'tch"`)],
        'a method holding a quote: repr writes it in double quotes, never in single ones'),
    rule(777, 'a response status, as repr prints it', 'port_projects_status_with_a_quote',
        (d) => { responses(op(d, 'listProjects'))["2'XX"] = clone(response(op(d, 'listProjects'), '200')); },
        [onDecl(`${PROJECTS}: response status "2'XX"`)],
        'a response status holding a quote, as repr writes it'),
    rule(943, 'a window in words, as repr prints it', 'port_app_window_in_words_with_a_quote',
        (d) => { op(d, 'createApp')['x-gb-idempotency-window'] = "it's a day"; },
        [onDecl(`POST /v1/projects/{projectId}/apps: x-gb-idempotency-window "it's a day" is free text, not {basis, seconds}`)],
        'the window written as words holding a quote, as repr writes them'),
    rule(1152, "the job's states, as values", 'port_job_state_a_number',
        (d) => { list(prop(sch(d, 'Job'), 'state').enum).push(7); },
        [onDecl("#/components/schemas/Job: state [7, 'abandoned', 'failed', 'queued', 'refused', 'running', 'succeeded'] is not the worker's states")],
        "a job's state written as a number: the values printed, sorted by their text, never their texts"),
    rule(1212, "a refusal's reasons, as values", 'port_refusal_reason_a_number',
        (d) => { obj(sch(d, 'RefusalUnsupportedField').properties).reason = { const: 5 }; },
        [onDecl("#/components/schemas/JobOutcome: refused reasons differ from the worker's: missing ['unsupported_field'], extra [5]")],
        "a refusal's reason written as a number: printed 5, never '5'"),
    rule(1219, "an abandonment's reasons, as values", 'port_abandonment_reasons_numbers',
        (d) => { prop(sch(d, 'AbandonedOutcome'), 'reason').enum = [1, 2]; },
        [onDecl("#/components/schemas/JobOutcome: abandoned reasons [1, 2] are not ['project_gone', 'project_replaced']")],
        "an abandonment's reasons written as numbers: printed [1, 2], never their texts"),
    rule(908, "the edge search's consent, as values", 'port_edge_search_consent_a_number',
        (d) => { obj(sch(d, 'Consent').properties).mode = { const: 1 }; },
        [onDecl(`${SEARCHING}: the edge search's consent admits [1], not masked and clear`)],
        "the consent's mode a number: printed [1], never ['1']"),
    rule(1057, "a projection's omitted names, as values", 'port_key_projection_omits_a_number',
        (d) => { projection(op(d, 'createKey'), '201').omit = [5]; },
        [onDecl("POST /v1/projects/{projectId}/keys: CLI projection of 201 omits [5] but the secrets are ['apiKey']")],
        "the key's projection omits a number: printed [5], never ['5']",
        { probe: probe('red', "the key's projection omits 5, and not apiKey: the canary of apiKey reaches the stdout of gb keys create") }),
    // the conditions as the gate reads them: truth by pyTruthy (a text true, {} false), and a member null as absent (isNone)
    rule(810, 'a security that is no list asks for its schemes', 'port_projects_security_as_a_text_wants_its_schemes',
        (d) => { op(d, 'listProjects').security = 'session'; },
        [onDecl(`${PROJECTS}: x-gb-credential 'bound' wants schemes among ['apiKey', 'session'] on plane core, not [] on 'core'`)],
        "the security written as a scheme's name, a text Python reads true: the credential's schemes are asked of it, "
            + 'never a security that is no list skipped (port_projects_security_as_a_text has the same change, for rules.ts:790)'),
    rule(805, 'a security that is no list asks for its 401', 'port_surface_security_as_a_text_wants_a_401',
        (d) => { op(d, 'getSurface').security = 'session'; },
        [onDecl('GET /v1/openapi.json: takes a credential but declares no 401')],
        'the surface, which takes no credential and answers no 401, given a security that is a text: Python reads it true'),
    rule(809, 'a credential named like a member of Object', 'port_projects_credential_named_constructor',
        (d) => { op(d, 'listProjects')['x-gb-credential'] = 'constructor'; },
        [onDecl(`${PROJECTS}: x-gb-credential 'constructor' not in its closed set`)],
        "a credential named constructor: the credentials' schemes read with the index of JavaScript reach Object's prototype, "
            + "where the gate prints its line, and would otherwise throw"),
    rule(1193, "a state's branch {}, the outcome as Python's or reads it", 'port_failure_an_empty_branch',
        (d) => {
            schemas(d).EmptyOutcome = {};
            obj(sch(d, 'JobOutcome')['x-gb-outcome-by-state']).failed = '#/components/schemas/EmptyOutcome';
            sch(d, 'JobOutcome').oneOf = list(sch(d, 'JobOutcome').oneOf).filter((b) => obj(b).$ref !== '#/components/schemas/FailedOutcome');
        },
        [onDecl('#/components/schemas/JobOutcome: worker branch failed-lasting-with-code (services/core/src/worker/ingestWorker.ts, failureOf) does not validate against the failed outcome: $: matches 0 branches of oneOf, not one')],
        "the failure's branch an empty schema, gone from oneOf: Python's or reads {} false and holds the failures to the outcome "
            + 'itself, which no longer has them; never to {}, which every value passes'),
    rule(985, 'a fields schema null is none', 'port_job_fields_of_null',
        (d) => { op(d, 'getJob')['x-gb-fields-of'] = null; },
        [onDecl(`${GET_JOB}: x-gb-fields without x-gb-fields-of, the schema the fields select from`)],
        "the fields' schema null, read as none, and the response's schema stands for it",
        { absent: [onDecl(`${GET_JOB}: x-gb-fields-of null does not resolve`)] }),
    rule(996, "a fields schema null, which names nothing to resolve", 'port_job_fields_of_null_its_answer_inline',
        (d) => {
            const o = op(d, 'getJob');
            o['x-gb-fields-of'] = null;
            obj(obj(response(o, '200').content, 'the content')['application/json'], 'the JSON answer').schema = clone(sch(d, 'Job'));
        },
        [onDecl(`${GET_JOB}: x-gb-fields without x-gb-fields-of, the schema the fields select from`)],
        "the fields' schema null and the answer's schema inline, so that nothing stands for it: the line says the fields name "
            + 'no schema, and nothing does not resolve',
        { absent: [onDecl(`${GET_JOB}: x-gb-fields-of None does not resolve`), onDecl(`${GET_JOB}: x-gb-fields-of null does not resolve`)] }),
    rule(1021, 'a never-field, as a value', 'port_job_never_field_a_null',
        (d) => {
            const o = op(d, 'getJob');
            o['x-gb-fields'] = [null];
            list(o['x-gb-never-fields']).push(null);
        },
        [onDecl(`${GET_JOB}: never-field None is in x-gb-fields`)],
        'a never-field null, among the fields as well: printed None, never null'),
    rule(966, 'fields null are none', 'port_job_fields_null',
        (d) => { op(d, 'getJob')['x-gb-fields'] = null; },
        [onDecl(`${GET_JOB}: Fields parameter without x-gb-fields`)],
        "the job status's fields null, read as none: ?fields= without them (rules.ts:967, the fields' rules not run)",
        { absent: [onDecl(`${GET_JOB}: x-gb-fields is not a list of names`)] }),
    rule(834, 'a credential null is none', 'port_surface_credential_null',
        (d) => { op(d, 'getSurface')['x-gb-credential'] = null; },
        [onDecl('GET /v1/openapi.json: x-gb-credential None not in its closed set')],
        'the credential null, read as none: no credential, so no complaint that the security is empty',
        { absent: [onDecl('GET /v1/openapi.json: takes a credential but security is empty')] }),
    {
        id: 'port_exchange_session_use_null', origin: { file: 'port', name: "rules.ts:658 a session's use null is none" }, target: 'declaration',
        mutate: (d) => { op(d, 'createSession')['x-gb-session-use'] = null; }, expect: 'green',
        note: "the exchange, which takes no session, with its use null: read as none, nothing printed, never "
            + 'a use declared without a session',
    },
    rule(888, 'a proof null is none', 'port_search_proof_null',
        (d) => { op(d, 'search')['x-gb-proof'] = null; },
        [onDecl(`${SEARCHING}: x-gb-proof None not in its closed set`)],
        'the sealed search\'s proof null, read as none: no proof other than the envelope declared',
        { absent: [onDecl(`${SEARCHING}: sealed with x-gb-proof None`)] }),
    // ---- a page, text/html, the consent page's alone (PAGES)
    rule(784, 'a page outside the consent page', 'port_job_answers_a_page',
        (d) => { obj(response(op(d, 'getJob'), '200').content)['text/html'] = { schema: { type: 'string' } }; },
        [onDecl(`${GET_JOB}: getJob 200 answers text/html: a page is the consent page alone, the provider's return's 200`)],
        "a job's state answered as a page beside its JSON: the boundary would write it where the declaration holds it"),
    rule(784, "a page at another status of the consent page's operation", 'port_callback_refusal_a_page',
        (d) => { obj(response(op(d, 'oauthCallback'), '400').content)['text/html'] = { schema: { type: 'string' } }; },
        [onDecl("GET /oauth/callback: oauthCallback 400 answers text/html: a page is the consent page alone, the provider's return's 200")],
        "the provider's return refused with a page: the consent page is its 200 alone"),
    rule(788, 'an operation that takes a page', 'port_consent_takes_a_page',
        (d) => { obj(obj(op(d, 'oauthConsent').requestBody).content)['text/html'] = { schema: { type: 'string' } }; },
        [onDecl('POST /oauth/consent: oauthConsent takes text/html: no operation takes a page')],
        "the consent's approval taking a page beside its form"),
    // ---- a tuple's places (prefixItems), read by every walk of a schema's tree as an array's items are
    rule(237, "the secrets' walk reads a tuple's places", 'port_tuple_place_named_like_a_secret',
        (d) => { obj(sch(d, 'Project').properties).pair = tuple([{ type: 'string' }, { type: 'object', properties: { apiKey: { type: 'string' } }, additionalProperties: false }]); },
        [onDecl(`${PROJECTS}: property data[].pair[1].apiKey of response 200 looks like a secret but has no x-gb-secret`)],
        "a project's pair whose second place holds a key named like a secret, unmarked: a place is a site as an item is",
        { probe: probe('red', 'gb projects list prints the response whole, which holds data[].pair[1].apiKey: the probe reads the place, and its canary reaches the stdout') }),
    rule(1362, "the walk of an outcome's open objects reads a tuple's places", 'port_tuple_place_open_in_the_outcome',
        (d) => { obj(sch(d, 'SucceededOutcome').properties).pair = tuple([{ type: 'object' }]); },
        [onDecl('the succeeded outcome is open at #/components/schemas/SucceededOutcome/properties/pair/prefixItems/0: an outcome is a closed object')],
        "a success whose pair's place is an object open to any member: an outcome is closed at a place as at an item"),
    rule(508, "the names of a schema's tree read in a tuple's places", 'port_tuple_place_exposes_a_never_field',
        (d) => { obj(sch(d, 'Job').properties).pair = tuple([{ type: 'object', properties: { body: { type: 'string' } }, additionalProperties: false }]); },
        [onDecl(`${GET_JOB}: the response exposes never-field body`)],
        "a job whose pair's place names the body: a never-field at a place is exposed as one at an item"),
    rule(485, "a schema reaches the job through a tuple's places", 'port_tuple_place_holds_a_job',
        (d) => { obj(sch(d, 'ProjectPage').properties).pair = tuple([sref('Job')]); },
        [onDecl(`${PROJECTS}: returns a Job without x-gb-never-fields ['body', 'content', 'payload', 'request']`)],
        "a page of projects whose pair's place is a job: an operation that returns a job at a place returns one"),
];

/** A tuple of `places`, each required and none past them, as the declaration writes one. */
function tuple(places: readonly Json[]): JsonObject {
    return { type: 'array', prefixItems: [...places], minItems: places.length, maxItems: places.length };
}

