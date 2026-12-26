// VARIANTS OF THE GATE'S RULES, A TO H: each rule with its control, the honest form green and the mutated form red for its
// reason; for the variants that touch an output of the CLI's view, the independent probe's expectation too (red alone on
// a leak or a view off the plaintext, green on an honest form; none where it has nothing to see).
//   A  the secrets on the node visited               B  the names of a secret at every depth
//   C  the signatures of the roles                   D  the job
//   E  POST /v1/edge-tokens                          F  the search
//   G  the masked history                            H  the chat

import { DECLARATION } from './names.ts';
import {
    CLI, CORE, EDGE, HISTORY, JOB, MCP, SEARCH, clone, list, obj, op, pop, prop, remove, renameSchema, sch,
    schemas, sref, swapNames,
} from './helpers.ts';
import type { DeclarationMutation, EmissionMutation, EmissionName, Expected, JsonObject, ProbeExpectation, Variant } from './types.ts';

const FILE = 'fix-r22/superficie/varianti_r22.py';

const at = (source: string, message: string): Expected => ({ source, message });
const onDecl = (message: string): Expected => at(DECLARATION, message);
const MARKER: JsonObject = { type: 'string', 'x-gb-secret': true, description: 'Synthetic bearer material; never print.' };

/** The probe's expectation as the list writes it: 1 red, 0 green, None nothing to see. */
type ModelProbe = 0 | 1 | null;

function probeOf(value: ModelProbe): ProbeExpectation | undefined {
    if (value === null) return undefined;
    return { verdict: value === 1 ? 'red' : 'green', from: 'model' };
}

type Extra = Partial<Pick<Variant, 'adapted' | 'baselineRenames' | 'g0Admitted'>>;

const VARIANTS: Variant[] = [];

function add(id: string, mutate: DeclarationMutation, expect: 'green' | readonly Expected[], probe: ModelProbe, note: string, extra: Extra = {}): void {
    const p = probeOf(probe);
    VARIANTS.push({ id, origin: { file: FILE, name: id }, target: 'declaration', mutate, expect, ...(p ? { probe: p } : {}), ...(note ? { note } : {}), ...extra });
}

function addOnEmission(id: string, target: EmissionName, mutate: EmissionMutation, expect: readonly Expected[], probe: ModelProbe, note: string): void {
    const p = probeOf(probe);
    VARIANTS.push({ id, origin: { file: FILE, name: id }, target, mutate, expect, ...(p ? { probe: p } : {}), ...(note ? { note } : {}) });
}

const content = (o: JsonObject, status: string): JsonObject => obj(obj(obj(o.responses)[status]).content);
const response = (o: JsonObject, status: string): JsonObject => obj(obj(o.responses)[status]);

const CONTAINERS: Record<string, { shape: JsonObject; suffix: string }> = {
    array: { shape: { type: 'array', minItems: 1, items: MARKER }, suffix: '[]' },
    map: { shape: { type: 'object', additionalProperties: MARKER }, suffix: '.*' },
    allof: { shape: { allOf: [MARKER] }, suffix: '/allOf/0' },
    anyof: { shape: { anyOf: [MARKER, { type: 'null' }] }, suffix: '/anyOf/0' },
    oneof: { shape: { oneOf: [MARKER, { type: 'null' }] }, suffix: '/oneOf/0' },
};

// ------------------------------------------------------------------------------------------------ A: the secrets
add('A0_honest_containers_unmarked', (d) => {
    Object.assign(obj(sch(d, 'Credential').properties), {
        labels: { type: 'array', items: { type: 'string' } }, tags: { type: 'object', additionalProperties: { type: 'string' } },
        note: { allOf: [{ type: 'string' }] }, alias: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        hint: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    });
}, 'green', 0, 'the five containers without a marker and with neutral names, on gb auth status: no false red');
for (const [key, { shape, suffix }] of Object.entries(CONTAINERS)) {
    add(`A1_${key}_in_a_secret_operation`, (d) => { obj(sch(d, 'SessionCreated').properties).bearer = clone(shape); }, [
        onDecl(`POST /v1/sessions: a secret nested at ['bearer${suffix}']`),
        onDecl('createSession 201 does not answer the delivery of a session'),
    ], 1, "the secret of a secret operation moved into a container: not the admitted form, and the role's signature");
    add(`A2_${key}_in_the_plaintext`, (d) => { obj(sch(d, 'EdgeTokenCreated').properties).extras = clone(shape); }, [
        onDecl(`POST /v1/edge-tokens: a secret nested at ['extras${suffix}'] (in the plaintext of the encrypted reply)`),
        at(CLI, `gb auth edge-token: projection 201 cannot represent the secret(s) at ['extras${suffix}']`),
    ], 1, 'a marked container in the plaintext of the encrypted reply, which the projection copies to stdout');
}
add('A3_marker_in_defs', (d) => { sch(d, 'Credential').$defs = { Hidden: clone(MARKER) }; }, [
    onDecl("GET /v1/credentials/current: a secret nested at ['$defs/Hidden']"),
], 1, "a marker in a definition of a response's schema ($defs): no instance location, never the admitted form");
add('A4_marked_array_in_an_mcp_view', (d) => {
    obj(sch(d, 'SearchRow').properties).secretRefs = { type: 'array', items: clone(MARKER) };
}, [
    onDecl("POST /v1/projects/{projectId}/search: a secret nested at ['data[].secretRefs[]'] (in the plaintext of the encrypted reply)"),
    at(EDGE, "POST /v1/projects/{projectId}/search: a secret nested at ['data[].secretRefs[]']"),
    at(MCP, "local/genesysbrain_search: the tool's outputSchema holds a secret"),
    at(MCP, "hosted/genesysbrain_search: the tool's outputSchema holds a secret"),
], 1, 'a marked container in the rows that reach both MCP planes and gb search');
add('A5_marked_object_at_the_top', (d) => {
    obj(sch(d, 'SessionCreated').properties).bearer = { type: 'object', 'x-gb-secret': true, properties: { value: { type: 'string' } } };
}, [onDecl('POST /v1/sessions: x-gb-secret at bearer of response 201 on a node that is not a string marked true')], 1,
'a top-level property marked, but not a string: not the admitted form');
add('A6_name_of_a_secret_in_an_error', (d) => { obj(sch(d, 'Problem').properties).token = { type: 'string' }; }, [
    onDecl('GET /v1/projects: property token of response 400 looks like a secret but has no x-gb-secret'),
], null, 'anywhere in a response: the problem+json of every 4xx and 5xx');
add('A7_marker_in_an_error', (d) => { obj(sch(d, 'Problem').properties).hint = clone(MARKER); }, [
    onDecl("GET /v1/projects: response 400 carries x-gb-secret at ['hint']: a secret never travels in an error"),
], null, '');

// ------------------------------------------------------------------------------------------------ B: the names
add('B0_honest_nested_neutral_name', (d) => {
    obj(sch(d, 'SearchRow').properties).refreshedAt = { type: 'string', format: 'date-time' };
}, 'green', 0, 'a nested property whose name is not a secret\'s, in the plaintext and in both MCP views');
add('B1_nested_refresh_token_in_the_mcp_views', (d) => { obj(sch(d, 'SearchRow').properties).refresh_token = { type: 'string' }; }, [
    onDecl('POST /v1/projects/{projectId}/search: property data[].refresh_token of response 200 (in the plaintext of the encrypted reply) looks like a secret but has no x-gb-secret'),
    at(EDGE, 'POST /v1/projects/{projectId}/search: property data[].refresh_token of response 200 looks like a secret'),
    at(MCP, "local/genesysbrain_search: the tool's outputSchema holds a property named like a secret at"),
    at(MCP, "hosted/genesysbrain_search: the tool's outputSchema holds a property named like a secret at"),
], 1, 'a known name nested in the rows, without the marker');
add('B2_nested_secret_in_the_masked_history', (d) => {
    obj(sch(d, 'MaskedMessage').properties).secret = { type: 'string' };
}, [
    onDecl('property data[].secret of response 200 (in the plaintext of the encrypted reply) looks like a secret'),
], 1, 'a known name nested in the plaintext of the masked history, which gb chat history prints decrypted');
add('B3_nested_api_key_in_the_projected_plaintext', (d) => {
    obj(sch(d, 'EdgeTokenCreated').properties).meta = { type: 'object', properties: { apiKey: { type: 'string' } } };
}, [
    onDecl('POST /v1/edge-tokens: property meta.apiKey of response 201 (in the plaintext of the encrypted reply) looks like a secret but has no x-gb-secret'),
    at(CLI, "gb auth edge-token: projection 201 cannot represent the secret(s) at ['meta.apiKey']"),
], 1, 'a known name nested in the plaintext that the projection copies to stdout');
add('B4_nested_api_key_in_another_spelling', (d) => { obj(sch(d, 'SearchRow').properties).api_key = { type: 'string' }; }, [
    onDecl('POST /v1/projects/{projectId}/search: property data[].api_key of response 200 (in the plaintext of the encrypted reply) looks like a secret but has no x-gb-secret'),
    at(MCP, "local/genesysbrain_search: the tool's outputSchema holds a property named like a secret at"),
], 1, 'api_key is apiKey: the names compared without case, underscores and dashes, in the gate and in the probe alike');

// ------------------------------------------------------------------------------------------------ C: the roles
function renameAllDeliveries(d: JsonObject): void {
    for (const [old, renamedTo] of [['SessionCreated', 'S1'], ['ApiKeyCreated', 'S2'], ['KeyAdopted', 'S3'], ['EdgeTokenCreated', 'S4'], ['TokenResponse', 'S5']] as const) {
        renameSchema(d, old, renamedTo);
    }
}

function swapSessionAndEdge(d: JsonObject): void {
    const s = op(d, 'createSession');
    const e = op(d, 'createEdgeToken');
    obj(content(s, '201')['application/json']).schema = sref('EdgeTokenCreated');
    obj(response(e, '201')['x-gb-reply']).plaintext = sref('SessionCreated');
    obj(obj(s['x-gb-cli-output'])['201']).omit = ['token'];
    obj(obj(e['x-gb-cli-output'])['201']).omit = ['bearer'];
}

function swapKeyAndAdoption(d: JsonObject): void {
    obj(content(op(d, 'createKey'), '201')['application/json']).schema = sref('KeyAdopted');
    obj(content(op(d, 'adoptKey'), '201')['application/json']).schema = sref('ApiKeyCreated');
}

function swapSessionAndAsToken(d: JsonObject): void {
    obj(content(op(d, 'createSession'), '201')['application/json']).schema = sref('TokenResponse');
    obj(obj(op(d, 'createSession')['x-gb-cli-output'])['201']).omit = ['access_token', 'refresh_token'];
    obj(content(op(d, 'oauthToken'), '200')['application/json']).schema = sref('SessionCreated');
}

function swapKeyAndAdoptionRenamed(d: JsonObject): void {
    obj(content(op(d, 'createKey'), '201')['application/json']).schema = sref('S3');
    obj(content(op(d, 'adoptKey'), '201')['application/json']).schema = sref('S2');
}

add('C0_honest_delivery_schemas_renamed', renameAllDeliveries, 'green', 0,
    'the five delivery schemas renamed, every $ref with them: the signatures are on the resolved schema');
add('C1_honest_delivery_names_swapped', (d) => swapNames(d, 'SessionCreated', 'EdgeTokenCreated'), 'green', 0,
    'SessionCreated and EdgeTokenCreated swap their names, each operation keeps its structure');
add('C2_session_and_edge_token_answers_swapped', swapSessionAndEdge, [
    onDecl('createSession 201 does not answer the delivery of a session'),
    onDecl('createEdgeToken 201 does not answer the delivery of an edge token'),
    onDecl('createSession 201 answers the signature of the delivery of an edge token'),
    onDecl('createEdgeToken 201 answers the signature of the delivery of a session'),
    onDecl('createSession 201 answers an edge token in clear'),
], null, 'the two answers swapped between their routes (no stdout reveals it: the probe has nothing to see)');
add('C3_key_and_adoption_answers_swapped', swapKeyAndAdoption, [
    onDecl('createKey 201 does not answer the delivery of a key'), onDecl('adoptKey 201 does not answer the adoption'),
    onDecl('createKey 201 answers the signature of the adoption'), onDecl('adoptKey 201 answers the signature of the delivery of a key'),
], null, '');
add('C4_session_and_as_token_answers_swapped', swapSessionAndAsToken, [
    onDecl('createSession 201 does not answer the delivery of a session'),
    onDecl("oauthToken 200 does not answer the delivery of the authorization server's token"),
    onDecl("createSession 201 answers the signature of the delivery of the authorization server's token"),
    onDecl('oauthToken 200 answers the signature of the delivery of a session'),
], null, '');
add('C5_edge_token_audience_changed', (d) => { prop(sch(d, 'EdgeTokenCreated'), 'audience').const = 'edge-mcp'; }, [
    onDecl('createEdgeToken 201 does not answer the delivery of an edge token'),
], null, 'the const that tells the edge token apart (audience edge-rest) changed');
add('C6_renamed_and_swapped', (d) => { renameAllDeliveries(d); swapKeyAndAdoptionRenamed(d); }, [
    onDecl('createKey 201 answers the signature of the adoption'), onDecl('adoptKey 201 answers the signature of the delivery of a key'),
], null, 'the schemas renamed and the answers swapped: red under any name');
add('C7_honest_encrypted_reply_renamed', (d) => {
    renameSchema(d, 'EncryptedReply', 'SealedForTheReplyKey');
    renameSchema(d, 'ReplyKey', 'EphemeralKey');
    renameSchema(d, 'ReplyKeyBody', 'KeyCarrier');
}, 'green', 0, 'the encrypted reply, the reply key and its body renamed: found by structure, not by name');
add('C8_second_secret_in_a_delivery', (d) => {
    obj(sch(d, 'SessionCreated').properties).refreshBearer = { type: 'string', 'x-gb-secret': true };
}, [
    onDecl('createSession 201 does not answer the delivery of a session'),
    onDecl("POST /v1/sessions: CLI projection of 201 omits ['bearer'] but the secrets are ['bearer', 'refreshBearer']"),
    at(CLI, 'gb auth login: CLI stdout of 201 exposes the secret refreshBearer'),
], 1, "a second secret in the admitted form, in a delivery that has one: the role's signature, and the projection");

// ------------------------------------------------------------------------------------------------ D: the job
function dropOutcomeProperty(d: JsonObject): void {
    pop(obj(sch(d, 'Job').properties), 'outcome');
}

function dropOutcomeField(d: JsonObject): void {
    for (const oid of ['getJob', 'edgeGetJob']) remove(list(op(d, oid)['x-gb-fields']), 'outcome');
}

function dropOutcome(d: JsonObject): void {
    dropOutcomeProperty(d);
    dropOutcomeField(d);
}

add('D0_honest_job_and_outcome_renamed', (d) => { renameSchema(d, 'Job', 'JobView'); renameSchema(d, 'JobOutcome', 'OutcomeView'); }, 'green', null,
    'the job and its outcome renamed together: the job status names its schema (x-gb-fields-of)', {
        baselineRenames: [['JobOutcome', 'OutcomeView']],
        adapted: "the oracle's baseline names JobOutcome (the three branches of invalid_extracted_fact of the model's worker, which "
            + "the 4-bis/0's outcome does not admit): renamed, those nine lines are printed under OutcomeView, and the variant adds none",
    });
add('D1_outcome_property_removed', dropOutcomeProperty, [
    onDecl('getJob: the job #/components/schemas/Job has no outcome among its properties'),
], null, '');
add('D2_outcome_field_removed', dropOutcomeField, [
    onDecl('getJob: outcome is not among x-gb-fields'), onDecl('edgeGetJob: outcome is not among x-gb-fields'),
], null, '');
add('D3_job_schema_removed', (d) => { pop(schemas(d), 'Job'); }, [
    onDecl('getJob: the schema the job status names, #/components/schemas/Job, is not there or does not resolve'),
    onDecl('edgeGetJob: the schema the job status names, #/components/schemas/Job, is not there or does not resolve'),
], null, '');
add('D4_fields_of_removed', (d) => { for (const oid of ['getJob', 'edgeGetJob']) pop(op(d, oid), 'x-gb-fields-of'); }, [
    onDecl('getJob: no x-gb-fields-of: the job status names no schema'),
], null, '');
add('D5_outcome_schema_removed', (d) => { pop(schemas(d), 'JobOutcome'); }, [
    onDecl('the outcome of the job #/components/schemas/Job does not resolve to a schema'),
], null, '');
add('D6_wrong_states_without_the_outcome', (d) => { dropOutcome(d); prop(sch(d, 'Job'), 'state').enum = ['queued', 'running']; }, [
    onDecl("#/components/schemas/Job: state ['queued', 'running'] is not the worker's states"),
], null, '');
add('D7_wrong_attempts_without_the_outcome', (d) => { dropOutcome(d); prop(sch(d, 'Job'), 'attempts').maximum = 5; }, [
    onDecl('#/components/schemas/Job: attempts maximum 5 is not 3'),
], null, '');
add('D8_state_without_its_values_without_the_outcome', (d) => { dropOutcome(d); obj(sch(d, 'Job').properties).state = { type: 'string' }; }, [
    onDecl('#/components/schemas/Job: the job has no state with its closed set of values'),
], null, '');
add('D9_renamed_job_wrong_state_without_the_outcome', (d) => {
    dropOutcome(d);
    prop(sch(d, 'Job'), 'state').enum = ['queued'];
    renameSchema(d, 'Job', 'JobView');
}, [onDecl("#/components/schemas/JobView: state ['queued'] is not the worker's states")], null, '');
add('D10_renamed_job_without_never_fields', (d) => {
    renameSchema(d, 'Job', 'JobView');
    for (const oid of ['getJob', 'edgeGetJob']) pop(op(d, oid), 'x-gb-never-fields');
}, [onDecl(`GET ${JOB}: returns a Job without x-gb-never-fields ['body', 'content', 'payload', 'request']`)], null,
'the never-fields of the job are required of its route\'s answer, never of a schema\'s name');
add('D11_honest_dry_run_result_renamed', (d) => renameSchema(d, 'DryRunResult', 'DryRunAnswer'), 'green', null,
    "the dry run's result by its structure: an innocent rename stays green");
add('D12_dry_run_result_changed', (d) => { prop(sch(d, 'DryRunResult'), 'wouldAccept').const = false; }, [
    onDecl('POST /v1/projects/{projectId}/keys: dryRun without a 200 response of DryRunResult'),
], null, '');

// ------------------------------------------------------------------------------------------------ E: the edge token
function edgeInClear(d: JsonObject): void {
    const r = response(op(d, 'createEdgeToken'), '201');
    pop(r, 'x-gb-reply');
    r.content = { 'application/json': { schema: sref('EdgeTokenCreated') } };
}

function keyElsewhere(where: string, name: string): DeclarationMutation {
    return (d) => {
        const o = op(d, 'createEdgeToken');
        pop(o, 'requestBody');
        o.parameters = [...list(o.parameters), {
            name, in: where, required: true, description: 'the reply key, as base64url JSON', schema: { type: 'string' },
        }];
        obj(response(o, '201')['x-gb-reply']).replyKey = { in: where, name };
    };
}

const KEY_NOT_IN_THE_BODY = 'POST /v1/edge-tokens: the reply key of response 201 is not required in the body';
const KEY_IN_ENGLISH = 'the parameter\'s description in English ("the reply key, as base64url JSON")';
add('E1_edge_token_in_clear', edgeInClear, [
    onDecl('createEdgeToken 201 answers an edge token in clear'), onDecl('createEdgeToken 201 does not answer the delivery of an edge token'),
], 0, 'the gbe_ in clear on the core: the transport, which no stdout reveals (the CLI still projects): the probe is green');
add('E2_without_reply_key', (d) => { pop(op(d, 'createEdgeToken'), 'requestBody'); }, [onDecl(KEY_NOT_IN_THE_BODY)], 0, '');
add('E2b_reply_key_optional', (d) => { sch(d, 'ReplyKeyBody').required = []; }, [onDecl(KEY_NOT_IN_THE_BODY)], 0, '');
add('E2c_body_open', (d) => { pop(sch(d, 'ReplyKeyBody'), 'additionalProperties'); }, [onDecl(KEY_NOT_IN_THE_BODY)], 0, '');
add('E2d_reply_key_with_the_private_part', (d) => {
    obj(sch(d, 'ReplyKey').properties).d = { type: 'string' };
    list(sch(d, 'ReplyKey').required).push('d');
}, [onDecl(KEY_NOT_IN_THE_BODY)], 0, 'a JWK with d, the private part: not a reply key');
add('E3_reply_key_in_a_header', keyElsewhere('header', 'GB-Reply-Key'), [
    onDecl("POST /v1/edge-tokens: the reply key of response 201 comes from {'in': 'header', 'name': 'GB-Reply-Key'}"),
    onDecl('createEdgeToken 201 does not answer the delivery of an edge token'),
], 0, 'a header the proof does not cover (hh covers the effect headers only)', { adapted: KEY_IN_ENGLISH });
add('E4_reply_key_in_the_query', keyElsewhere('query', 'replyKey'), [
    onDecl("POST /v1/edge-tokens: the reply key of response 201 comes from {'in': 'query', 'name': 'replyKey'}"),
], 0, '', { adapted: KEY_IN_ENGLISH });
add('E5_another_profile', (d) => { obj(response(op(d, 'createEdgeToken'), '201')['x-gb-reply']).profile = 'gbcrep/2'; }, [
    onDecl("POST /v1/edge-tokens: response 201 declares the reply profile 'gbcrep/2', not gbcrep/1"),
], 0, '');
const FIVE_SEGMENTS = ['^[A-Za-z0-9_-]+', '[A-Za-z0-9_-]+', '[A-Za-z0-9_-]+', '[A-Za-z0-9_-]+', '[A-Za-z0-9_-]+$'].join(`${String.fromCharCode(92)}.`);
add('E5b_another_profile_by_its_form', (d) => { prop(sch(d, 'EncryptedReply'), 'reply').pattern = FIVE_SEGMENTS; }, [
    onDecl('POST /v1/edge-tokens: response 201 declares x-gb-reply and answers no encrypted reply'),
    onDecl('POST /v1/projects/{projectId}/tools/records: toolRecords 200 answers #/components/schemas/EncryptedReply in clear'),
], null, 'a JWE whose encrypted key is not empty (a wrapped key, not ECDH-ES direct): not gbcrep/1',
{ adapted: 'the search answers its reply with a rendering beside it (RenderedReply, gbreply/1): the form read where an opened tool answers EncryptedReply' });
add('E6_cli_prints_the_plaintext', (d) => { pop(op(d, 'createEdgeToken'), 'x-gb-cli-output'); }, [
    onDecl("POST /v1/edge-tokens: CLI output of 201 carries the secret(s) ['token'] but declares no projection"),
    at(CLI, "gb auth edge-token: output 201 prints the decrypted plaintext, which carries the secret(s) ['token']"),
], 1, 'no projection declared: the emitter makes the output decrypted, the plaintext with the token');
addOnEmission('E7_cli_prints_the_ciphertext', CLI, (doc) => {
    for (const c of list(doc.commands)) {
        if (obj(c).command !== 'gb auth edge-token') continue;
        obj(c).outputs = [{
            status: '201', kind: 'response', mediaType: 'application/json',
            schema: `${CORE}#/paths/~1v1~1edge-tokens/post/responses/201/content/application~1json/schema`,
        }];
    }
}, [at(CLI, 'gb auth edge-token: output 201 is the encrypted reply itself, not its plaintext')], 1,
'the form of cli_prints_the_http_secret on the encrypted reply: the view on the ciphertext');
add('E8_encrypted_reply_without_x_gb_reply', (d) => { pop(response(op(d, 'createEdgeToken'), '201'), 'x-gb-reply'); }, [
    onDecl('POST /v1/edge-tokens: response 201 answers an encrypted reply without x-gb-reply'),
], null, 'the plaintext undeclared: the probe cannot know it (and says it sees three outputs with a secret)');
add('E11_encrypted_reply_without_no_store', (d) => { pop(response(op(d, 'search'), '200'), 'headers'); }, [
    onDecl(`POST ${SEARCH}: response 200, an encrypted reply, without Cache-Control: no-store`),
], null, "the profile's body is { reply } with no-store: also where the plaintext carries no secret");
const JWE_EMPTY_KEY = ['^[A-Za-z0-9_-]+', '', '[A-Za-z0-9_-]+', '[A-Za-z0-9_-]+', '[A-Za-z0-9_-]+$'].join(`${String.fromCharCode(92)}.`);
addOnEmission('E9_mcp_view_on_the_ciphertext', MCP, (doc) => {
    for (const t of list(doc.tools)) {
        const tool = obj(t);
        if (tool.server === 'local' && tool.name === 'genesysbrain_search') {
            tool.outputSchema = {
                type: 'object', allOf: [{
                    type: 'object', additionalProperties: false, required: ['reply'], properties: { reply: { type: 'string', pattern: JWE_EMPTY_KEY } },
                }],
            };
        }
    }
}, [at(MCP, "local/genesysbrain_search: the tool's outputSchema is an encrypted reply, not its plaintext")], null, '');
add('E10_gbcrep_on_the_edge', (d) => {
    obj(op(d, 'edgeSearch').responses)['200'] = {
        description: 'Encrypted.', content: { 'application/json': { schema: sref('EncryptedReply') } },
        'x-gb-reply': { profile: 'gbcrep/1', plaintext: sref('SearchResult'), replyKey: { in: 'body', property: 'replyKey' } },
    };
}, [onDecl('POST /v1/projects/{projectId}/search: the reply key of response 200 comes from the body, which no required GB-Request-Proof covers')],
null, 'the edge stays in clear on TLS: the reply key has no proof there', { adapted: 'the response\'s description in English ("Encrypted.")' });

// ------------------------------------------------------------------------------------------------ F: the search
function searchMaskedInClear(keepReply: boolean): DeclarationMutation {
    return (d) => {
        const r = response(op(d, 'search'), '200');
        obj(obj(r.content)['application/json']).schema = { oneOf: [sref('SearchResult'), sref('RenderedReply')] };
        if (!keepReply) pop(r, 'x-gb-reply');
    };
}

add('F1_masked_branch_in_clear', searchMaskedInClear(false), [onDecl('search 200 answers #/components/schemas/SearchResult in clear')], null,
    'the masked rows in clear on the core');
add('F1b_masked_branch_in_clear_with_x_gb_reply', searchMaskedInClear(true), [onDecl('search 200 answers #/components/schemas/SearchResult in clear')], null,
    'the masked rows in clear beside the rendered reply its x-gb-reply declares: the branch in clear alone');
add('F2_rpk_not_required', (d) => { pop(obj(response(op(d, 'search'), '200')['x-gb-reply']), 'replyKey'); }, [
    onDecl(`POST ${SEARCH}: the reply key of response 200 comes from None`),
], null, '');
add('F3_without_reply_key_required', (d) => { remove(list(op(d, 'search')['x-gb-errors']), 'reply_key_required'); }, [
    onDecl(`POST ${SEARCH}: rpk required in the envelope for response 200 without reply_key_required`),
], null, '');
add('F4_rendered_reply_carries_rows', (d) => {
    obj(sch(d, 'RenderedReply').properties).data = { type: 'array', items: sref('SearchRow') };
}, [
    onDecl('readHistory 200 answers #/components/schemas/RenderedReply in clear'),
], null, "rows in clear beside the masker's rendering: no longer its shape");

// ------------------------------------------------------------------------------------------------ G: the masked history
function historyAsGet(d: JsonObject): void {
    const o = op(d, 'readMaskedHistory');
    o.method = 'get';
    pop(o, 'requestBody');
    pop(o, 'x-gb-safe');
}

function listMessagesBack(d: JsonObject): void {
    const o = clone(op(d, 'readMaskedHistory'));
    Object.assign(o, { method: 'get', operationId: 'listMessages', path: '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages' });
    pop(o, 'requestBody');
    pop(o, 'x-gb-safe');
    o['x-gb-cli'] = false;
    o['x-gb-mcp'] = false;
    obj(o.responses)['200'] = { description: 'A page.', content: { 'application/json': { schema: sref('MaskedMessagePage') } } };
    list(d.operations).push(o);
}

add('G0_honest_history_page_renamed', (d) => renameSchema(d, 'MaskedMessagePage', 'HistoryPage'), 'green', 0,
    'the plaintext of the masked history renamed: found by structure and by x-gb-reply, not by name');
add('G1_masked_history_as_a_get', historyAsGet, [
    onDecl('readMaskedHistory reads the history with a GET'), onDecl('readMaskedHistory is declared at GET'),
    onDecl(`GET ${HISTORY}: the reply key of response 200 is not required in the body`),
], null, '');
add('G2_masked_history_without_reply_key', (d) => { pop(op(d, 'readMaskedHistory'), 'requestBody'); }, [
    onDecl(`POST ${HISTORY}: the reply key of response 200 is not required in the body`),
], null, '');
add('G3_masked_page_in_clear', (d) => {
    const r = response(op(d, 'readMaskedHistory'), '200');
    pop(r, 'x-gb-reply');
    r.content = { 'application/json': { schema: sref('MaskedMessagePage') } };
}, [onDecl('readMaskedHistory 200 answers #/components/schemas/MaskedMessagePage in clear')], null, '');
add('G4_list_messages_back', listMessagesBack, [onDecl('listMessages is not in the role table')], null,
    'a GET of the messages declared beside the route that lists them', { adapted: 'the response\'s description in English ("A page.")' });

// ------------------------------------------------------------------------------------------------ H: the chat
add('H1_chat_answers_in_clear', (d) => {
    const r = response(op(d, 'sendMessage'), '200');
    pop(r, 'x-gb-reply');
    r.content = { 'application/json': { schema: sref('ChatResult') } };
}, [onDecl('sendMessage 200 answers #/components/schemas/ChatResult in clear')], null, "the turn's reply in clear, never the masked in clear of a content route");

/** The 69, in their list's order. */
export const VARIANTS22: readonly Variant[] = VARIANTS;
