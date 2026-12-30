// THE 115 MUTATIONS of the gate, on this declaration: the nine, each twice (on the emission, edited by hand: G0 red and
// the rule; on the declaration, emitted again: the rule alone), the eight whose ids open with author_ (EIGHT), those each on
// one rule (NEW), the roles (P), and those on an emission alone. Each keeps its list and its name there as its origin (originOf), its change
// and its expected lines; where this declaration holds a contract otherwise, `adapted` says what differs and why. Their
// prose is English, as every string this repository holds; a mutation's text that a rule reads -- a count, a free text --
// keeps what it proves.

import type { Json } from '../../../packages/surface/src/describe.ts';
import { DECLARATION } from './names.ts';
import {
    CLI, CORE, EDGE, INTERNAL, JOB, KEYS, MCP, SERVED_REFUSES, SERVED_REFUSES_WHY, clone, dropParameter, isObject, jsonEqual, list, obj, op,
    parameters, pathOp, pop, prop, ref, remove, sch, schemas, update,
} from './helpers.ts';
import type { DeclarationMutation, EmissionMutation, EmissionName, Expected, JsonObject, ProbeExpectation, Variant } from './types.ts';

const FILE = 'fix-r22/superficie/mutazioni.py';

const at = (source: string, message: string): Expected => ({ source, message });
const onDecl = (message: string): Expected => at(DECLARATION, message);

/**
 * The probe's expectation on a mutation that touches the CLI's view, for which its list holds no probe's verdict:
 * one of this file's own (`from: 'port'`), with the reason, for the mutations whose CLI view differs from the honest one where
 * the probe reads it.
 */
const probe = (verdict: 'red' | 'green', why: string): ProbeExpectation => ({ verdict, from: 'port', why });

type Extra = Partial<Pick<Variant, 'note' | 'adapted' | 'probe' | 'baselineRenames' | 'g0Admitted'>>;

/**
 * The words a variant's id says in English where its name in its list does not, as [ours, the list's]: data, so that a
 * variant's origin names it as its list does.
 */
const MODEL_WORDS: ReadonlyArray<readonly [string, string]> = [['hole_', 'buco_'], ['reason_', 'ragione_']];

/**
 * A mutation's origin: the list that holds it and its name there. The list prefixes the author's
 * eight and suffixes each of the nine, which the ids here say in English: author_, and __emission or __declaration.
 */
function originOf(id: string, list: string): { file: string; name: string } {
    const nine = /^(.*)__(emission|declaration)$/.exec(id);
    if (list === 'NINE' && nine) return { file: FILE, name: `NINE ${nine[1]}, on the ${nine[2]}` };
    if (list === 'EIGHT') return { file: FILE, name: `EIGHT ${id.replace(/^author_/, '')}` };
    const model = MODEL_WORDS.reduce((name, [ours, theirs]) => (name.startsWith(ours) ? `${theirs}${name.slice(ours.length)}` : name), id);
    return { file: FILE, name: `${list} ${model}` };
}

function declaration(id: string, list: string, mutate: DeclarationMutation, expect: readonly Expected[], extra: Extra = {}): Variant {
    return { id, origin: originOf(id, list), target: 'declaration', mutate, expect, ...extra };
}

function emission(id: string, list: string, target: EmissionName, mutate: EmissionMutation, expect: readonly Expected[], extra: Extra = {}): Variant {
    return { id, origin: originOf(id, list), target, mutate, expect, ...extra };
}

const responses = (o: JsonObject): JsonObject => obj(o.responses, 'responses');
const errors = (o: JsonObject): Json[] => list(o['x-gb-errors'], 'x-gb-errors');
const params = (o: JsonObject): Json[] => list(o.parameters, 'parameters');

// ------------------------------------------------------------------------------------------------ the nine
type Nine = { name: string; onDecl: DeclarationMutation; onEmission: (doc: JsonObject) => void; document: EmissionName; message: string };

const NINE: Nine[] = [
    {
        name: 'unknown_security_scheme',
        onDecl: (d) => { op(d, 'listProjects').security = [{ unknownAuth: [] }]; },
        onEmission: (d) => { pathOp(d, '/v1/projects', 'get').security = [{ unknownAuth: [] }]; },
        document: CORE, message: 'GET /v1/projects: security scheme unknownAuth is not declared',
    },
    {
        name: 'empty_security_requirement',
        onDecl: (d) => { op(d, 'listProjects').security = [{}]; },
        onEmission: (d) => { pathOp(d, '/v1/projects', 'get').security = [{}]; },
        document: CORE, message: 'GET /v1/projects: empty security requirement {}',
    },
    {
        name: 'drop_request_proof',
        onDecl: (d) => dropParameter(op(d, 'listProjects'), 'RequestProof'),
        onEmission: (d) => dropParameter(pathOp(d, '/v1/projects', 'get'), 'RequestProof'),
        document: CORE, message: 'GET /v1/projects: bound credential on the core without GB-Request-Proof',
    },
    {
        name: 'optional_idempotency_header',
        onDecl: (d) => { obj(parameters(d).IdempotencyKey).required = false; },
        onEmission: (d) => { obj(obj(obj(d.components).parameters).IdempotencyKey).required = false; },
        document: CORE, message: 'POST /v1/projects/{projectId}/keys: idempotency required but the Idempotency-Key header is not required',
    },
    {
        name: 'negative_idempotency_window',
        onDecl: (d) => { op(d, 'createKey')['x-gb-idempotency-window'] = -1; },
        onEmission: (d) => { pathOp(d, KEYS, 'post')['x-gb-idempotency-window'] = -1; },
        document: CORE, message: 'POST /v1/projects/{projectId}/keys: x-gb-idempotency-window -1 is a bare number, not {basis, seconds}, and negative',
    },
    {
        name: 'invalid_json_schema_type',
        onDecl: (d) => { sch(d, 'Job').type = 'banana'; },
        onEmission: (d) => { obj(obj(obj(d.components).schemas).Job).type = 'banana'; },
        document: CORE, message: "#/components/schemas/Job: type 'banana' is not a JSON Schema type",
    },
    {
        name: 'job_leaks_body',
        onDecl: (d) => { obj(sch(d, 'Job').properties).body = { type: 'object' }; },
        onEmission: (d) => { obj(obj(obj(obj(d.components).schemas).Job).properties).body = { type: 'object' }; },
        document: CORE, message: `GET ${JOB}: the response exposes never-field body`,
    },
    {
        name: 'internal_is_public',
        onDecl: (d) => { op(d, 'internalIngestMasked')['x-gb-stability'] = 'stable'; },
        onEmission: (d) => { pathOp(d, '/v1/ingest', 'post')['x-gb-stability'] = 'stable'; },
        document: INTERNAL, message: "POST /v1/ingest: x-gb-stability 'stable' on an internal operation",
    },
    {
        name: 'drop_response_schema',
        onDecl: (d) => { obj(responses(op(d, 'getJob'))['200']).content = {}; },
        onEmission: (d) => { obj(responses(pathOp(d, JOB, 'get'))['200']).content = {}; },
        document: CORE, message: `GET ${JOB}: response 200 has no content with a schema`,
    },
];

const NINE_VARIANTS: Variant[] = NINE.flatMap((n) => [
    emission(`${n.name}__emission`, 'NINE', n.document, (doc) => n.onEmission(doc), [at(n.document, n.message)]),
    declaration(`${n.name}__declaration`, 'NINE', n.onDecl, [onDecl(n.message)]),
]);

// ------------------------------------------------------------------------------------------------ the author's eight
const EIGHT: Variant[] = [
    declaration('author_drop_401', 'EIGHT', (d) => { pop(responses(op(d, 'getKey')), '401'); },
        [onDecl('GET /v1/projects/{projectId}/keys/{keyId}: takes a credential but declares no 401')]),
    declaration('author_undeclared_status', 'EIGHT', (d) => { errors(op(d, 'getKey')).push('rate_limited'); },
        [onDecl('error code rate_limited is a 429, not among the responses')]),
    declaration('author_credential_none', 'EIGHT', (d) => { op(d, 'getKey')['x-gb-credential'] = 'none'; },
        [onDecl("x-gb-credential 'none' with security")]),
    declaration('author_sealed_without_jose', 'EIGHT', (d) => {
        obj(op(d, 'search').requestBody).content = { 'application/json': { schema: { type: 'object' } } };
    }, [onDecl('sealed but no application/jose body')]),
    declaration('author_no_errors', 'EIGHT', (d) => { pop(op(d, 'listApps'), 'x-gb-errors'); },
        [onDecl('public operation without x-gb-errors')]),
    declaration('author_retired_code', 'EIGHT', (d) => { errors(op(d, 'listKeys')).push('no_scope'); },
        [onDecl('error code no_scope does not travel on the wire')]),
    declaration('author_not_on_the_wire', 'EIGHT', (d) => { errors(op(d, 'listKeys')).push('invalid_cursor'); },
        [onDecl('error code invalid_cursor does not travel on the wire')]),
    declaration('author_no_window', 'EIGHT', (d) => { pop(op(d, 'createKey'), 'x-gb-idempotency-window'); },
        [onDecl('takes an idempotency key but publishes no x-gb-idempotency-window')]),
];

// ------------------------------------------------------------------------------------------------ the new ones
function invalidRequestWithIssues(d: JsonObject): void {
    schemas(d).RefusalInvalidRequest = {
        type: 'object', additionalProperties: false, required: ['reason', 'issues'],
        properties: {
            reason: { const: 'invalid_request' },
            issues: { type: 'array', items: { type: 'object', required: ['path', 'code'], properties: { path: { type: 'string' }, code: { type: 'string' } } } },
        },
    };
}

function dropCredentialRevoked(d: JsonObject): void {
    const s = sch(d, 'RefusedOutcome');
    s.oneOf = list(s.oneOf).filter((x) => !jsonEqual(x, ref('RefusalCredentialRevoked', 'schemas')));
    pop(schemas(d), 'RefusalCredentialRevoked');
}

const PLURAL = 'the model counts in the singular ("5 statement, 8 round trip"); this declaration counts in English, in the plural, '
    + 'and the gate with it (the oracle\'s DELEGATION_COST): the expected message says "5 statements, 8 round trips"';

const NEW: Variant[] = [
    // the planes: what an edge operation takes, and the credential that mints an edge token
    declaration('r6_core_op_on_the_edge', 'NEW', (d) => { op(d, 'createKey')['x-gb-plane'] = 'edge'; }, [
        onDecl('POST /v1/projects/{projectId}/keys: security scheme session is not allowed on plane edge'),
        at(EDGE, 'declares security scheme session, not of plane edge')]),
    declaration('r6_session_on_an_edge_op', 'NEW', (d) => { op(d, 'edgeIngestMemory').security = [{ session: [] }]; }, [
        onDecl('POST /v1/projects/{projectId}/spaces/{spaceId}/memories: security scheme session is not allowed on plane edge')]),
    declaration('r6_sealed_search_at_the_edge', 'NEW', (d) => {
        obj(op(d, 'edgeSearch').requestBody).content = { 'application/jose': { schema: ref('SealedEnvelope', 'schemas') } };
    }, [onDecl('POST /v1/projects/{projectId}/search: edge operation takes application/jose')]),
    declaration('r6_request_proof_at_the_edge', 'NEW', (d) => { params(op(d, 'edgeGetJob')).push(ref('RequestProof')); }, [
        onDecl(`GET ${JOB}: proof parameter GB-Request-Proof on an edge operation`)]),
    declaration('r6_api_key_on_edge_tokens', 'NEW', (d) => { list(op(d, 'createEdgeToken').security).push({ apiKey: [] }); }, [
        onDecl('POST /v1/edge-tokens: POST /v1/edge-tokens accepts only session')]),
    // the job's fields and its outcome
    declaration('r7_required_with_a_selectable_field', 'NEW', (d) => { sch(d, 'Job').required = ['jobId', 'kind', 'state']; }, [
        onDecl(`GET ${JOB}: Job required ['jobId', 'kind', 'state'] differs from x-gb-fields-always ['jobId', 'state']`)]),
    declaration('r7_issues_instead_of_paths', 'NEW', invalidRequestWithIssues, [
        onDecl('worker branch refused-invalid-request (services/core/src/ingest/document/stageOne.ts, compose and rejectionOutcome) does not validate'),
        onDecl('negative control issues-instead-of-paths validates')], {
        adapted: "the branch's site is the one the gate's outcomes give it (tools/surface/workerOutcomes.ts: stageOne.ts, compose and "
            + "rejectionOutcome), never a line of a module: the expected lines name each branch by its id and that site",
    }),
    // the CLI's projection of a secret
    declaration('r4_secret_in_the_cli_projection', 'NEW', (d) => { obj(obj(op(d, 'createEdgeToken')['x-gb-cli-output'])['201']).omit = []; }, [
        onDecl("POST /v1/edge-tokens: CLI projection of 201 omits [] but the secrets are ['token']"),
        at(CLI, 'gb auth edge-token: CLI stdout of 201 exposes the secret token')], {
        probe: probe('red', 'the projection omits nothing: the canary of token reaches the stdout of gb auth edge-token'),
    }),
    declaration('r4_no_store_declared', 'NEW', (d) => { pop(obj(obj(op(d, 'createEdgeToken')['x-gb-cli-output'])['201']), 'store'); }, [
        onDecl('POST /v1/edge-tokens: CLI projection of 201 declares no store')], {
        probe: probe('red', 'a projection without a store: its stdout says where the secret went with a null kind, outside the declared projection'),
    }),
    // more, each on one rule
    declaration('masked_input_on_the_core', 'NEW', (d) => { op(d, 'internalIngestMasked')['x-gb-plane'] = 'core'; }, [
        onDecl('POST /v1/ingest: x-gb-masked-input on a non-internal operation')]),
    declaration('window_as_free_text', 'NEW', (d) => { op(d, 'createKey')['x-gb-idempotency-window'] = 'the life of the row'; }, [
        onDecl("x-gb-idempotency-window 'the life of the row' is free text, not {basis, seconds}")], {
        adapted: 'the free text in English ("the life of the row"): any string is free text to the rule',
    }),
    declaration('window_negative_seconds', 'NEW', (d) => { op(d, 'createApp')['x-gb-idempotency-window'] = { basis: 'row_lifetime', seconds: -1 }; }, [
        onDecl('POST /v1/projects/{projectId}/apps: x-gb-idempotency-window seconds -1 is negative')]),
    declaration('window_another_basis', 'NEW', (d) => { op(d, 'ingestMemory')['x-gb-idempotency-window'] = { basis: 'forever', seconds: 0 }; }, [
        onDecl("x-gb-idempotency-window basis 'forever' not in ['job_finished', 'row_lifetime']")]),
    declaration('idempotency_optional', 'NEW', (d) => { op(d, 'createApp')['x-gb-idempotency'] = 'optional'; }, [
        onDecl("POST /v1/projects/{projectId}/apps: x-gb-idempotency 'optional' not in its closed set")]),
    declaration('secret_unmarked', 'NEW', (d) => { pop(prop(sch(d, 'EdgeTokenCreated'), 'token'), 'x-gb-secret'); }, [
        onDecl('POST /v1/edge-tokens: property token of response 201 looks like a secret but has no x-gb-secret')], {
        probe: probe('red', 'token without its marker is a site by its name, a form the projection cannot represent'),
    }),
    declaration('secret_without_no_store', 'NEW', (d) => { pop(obj(responses(op(d, 'createEdgeToken'))['201']), 'headers'); }, [
        onDecl('POST /v1/edge-tokens: response 201 carries a secret without Cache-Control: no-store')]),
    declaration('tool_on_an_internal_operation', 'NEW', (d) => { op(d, 'internalIngestMasked')['x-gb-mcp'] = 'genesysbrain_ingest'; }, [
        onDecl('POST /v1/ingest: internal operation declares MCP tool genesysbrain_ingest')]),
    declaration('cli_on_an_edge_operation', 'NEW', (d) => { op(d, 'edgeGetJob')['x-gb-cli'] = 'gb jobs get --edge'; }, [
        onDecl(`GET ${JOB}: CLI command on a plane edge operation`)]),
    declaration('refusal_reason_dropped', 'NEW', dropCredentialRevoked, [
        onDecl("refused reasons differ from the worker's: missing ['credential_revoked']")]),
    declaration('outcome_takes_a_message', 'NEW', (d) => { obj(sch(d, 'FailedOutcome').properties).message = { type: 'string' }; }, [
        onDecl('negative control failed-with-a-message validates')]),
    declaration('fields_without_their_declaration', 'NEW', (d) => { params(op(d, 'listKeys')).push(ref('Fields')); }, [
        onDecl('GET /v1/projects/{projectId}/keys: Fields parameter without x-gb-fields')]),
    declaration('end_user_without_api_key', 'NEW', (d) => { params(op(d, 'listProjects')).push(ref('EndUser')); }, [
        onDecl('GET /v1/projects: GB-End-User without apiKey')]),
    declaration('envelope_proof_dropped', 'NEW', (d) => dropParameter(op(d, 'search'), 'EnvelopeProof'), [
        onDecl('POST /v1/projects/{projectId}/search: sealed operation without GB-Envelope-Proof')]),
    declaration('dry_run_without_its_200', 'NEW', (d) => { pop(responses(op(d, 'createApp')), '200'); }, [
        onDecl('POST /v1/projects/{projectId}/apps: dryRun without a 200 response of DryRunResult')]),
    declaration('rotation_proof_elsewhere', 'NEW', (d) => { op(d, 'createApp')['x-gb-proof'] = 'body-c9'; }, [
        onDecl("POST /v1/projects/{projectId}/apps: x-gb-proof 'body-c9' outside the key rotation")]),
    declaration('unknown_schema_keyword', 'NEW', (d) => { sch(d, 'Job').nullable = true; }, [
        onDecl("#/components/schemas/Job: unknown JSON Schema keyword 'nullable'")]),
    declaration('enum_empty', 'NEW', (d) => { prop(sch(d, 'Job'), 'state').enum = []; }, [onDecl('enum is empty or not a list')]),
    declaration('format_unknown', 'NEW', (d) => { prop(sch(d, 'Job'), 'enqueuedAt').format = 'timestamp'; }, [
        onDecl("format 'timestamp' is not a known format")]),
    declaration('required_not_a_property', 'NEW', (d) => { list(sch(d, 'Conversation').required).push('title'); }, [
        onDecl('#/components/schemas/Conversation: required title is not among the properties')]),
    declaration('never_field_selectable', 'NEW', (d) => { list(op(d, 'getJob')['x-gb-fields']).push('body'); }, [
        onDecl(`GET ${JOB}: never-field body is in x-gb-fields`)]),
    // the rules of single routes
    declaration('edge_host_on_the_core', 'NEW', (d) => { obj(obj(obj(d.planes).core).server).url = 'https://edge.{domain}'; }, [
        onDecl("planes.core: server 'https://edge.{domain}', not https://api.{domain}")]),
    declaration('edge_ingest_accepts_clear', 'NEW', (d) => {
        obj(sch(d, 'EdgeIngestRequest').properties).consent = ref('Consent', 'schemas');
    }, [onDecl("the edge ingest's consent admits ['clear', 'masked'], not masked only")]),
    declaration('adoption_keeps_the_old_material', 'NEW', (d) => {
        schemas(d).AdoptionRequest = { type: 'object', additionalProperties: false, required: ['clientKeyProof'], properties: { clientKeyProof: { type: 'string' } } };
    }, [onDecl("the adoption takes ['clientKeyProof'], not a new client key and its proof")]),
    declaration('adoption_without_revocation', 'NEW', (d) => {
        const adopted = sch(d, 'KeyAdopted');
        adopted.required = list(adopted.required).filter((name) => name !== 'replaced');
    }, [onDecl("the adoption's 201 is not a new key with its secret and the old one revoked")], {
        probe: probe('green', "the adoption's 201 loses replaced, which is the gate's to see: its secret is still projected away by name"),
        adapted: "KeyAdopted is one flat object here, not allOf of ApiKey and a member (the declaration's choice): the model set the "
            + "member's required to ['apiKey', 'secretShown'], which leaves replaced unrequired; here KeyAdopted's own required "
            + 'loses replaced, the same required names as the model\'s merged schema',
    }),
    declaration('rotation_without_key_not_held', 'NEW', (d) => { remove(errors(op(d, 'createKey')), 'key_not_held'); }, [
        onDecl('POST /v1/projects/{projectId}/keys: a rotation (replaces) without key_not_held')]),
    declaration('delegation_in_one_statement', 'NEW', (d) => {
        op(d, 'createKey')['x-gb-round-trips'] = '1 statement, 2 round trips (a conditioned INSERT ... SELECT)';
    }, [onDecl('POST /v1/projects/{projectId}/keys: a writer of the delegation costs 5 statements, 8 round trips')], {
        adapted: `${PLURAL}; the mutation's count in English too ("1 statement, 2 round trips (a conditioned INSERT ... SELECT)"), `
            + 'still not the cost of a writer',
    }),
];

// ------------------------------------------------------------------------------------------------ the roles (P)
// The holes: each breaks a rule of the roles by changing two fields of one operation coherently.
function unsealCoreIngest(d: JsonObject): void {
    const o = op(d, 'ingestMemory');
    o['x-gb-sealed'] = false;
    delete o['x-gb-sealed-payload'];
    o['x-gb-proof'] = 'request';
    dropParameter(o, 'EnvelopeProof');
    params(o).push(ref('RequestProof'));
    o.requestBody = { required: true, content: { 'application/json': { schema: ref('IngestPayload', 'schemas') } } };
}

function unsealCoreSearch(d: JsonObject): void {
    const o = op(d, 'search');
    o['x-gb-sealed'] = false;
    delete o['x-gb-sealed-payload'];
    o['x-gb-proof'] = 'request';
    dropParameter(o, 'EnvelopeProof');
    params(o).push(ref('RequestProof'));
    o.requestBody = { required: true, content: { 'application/json': { schema: ref('SearchPayload', 'schemas') } } };
}

function anonymousJobStatus(d: JsonObject): void {
    const o = op(d, 'getJob');
    o['x-gb-credential'] = 'none';
    o.security = [];
}

function anonymousJobStatusClean(d: JsonObject): void {
    anonymousJobStatus(d);
    const o = op(d, 'getJob');
    o['x-gb-proof'] = 'none';
    dropParameter(o, 'RequestProof');
}

function anonymousKeyEmission(d: JsonObject): void {
    const o = op(d, 'createKey');
    o['x-gb-credential'] = 'none';
    o.security = [];
    o['x-gb-proof'] = 'none';
    dropParameter(o, 'RequestProof');
}

function edgeJobStatusAnonymous(d: JsonObject): void {
    const o = op(d, 'edgeGetJob');
    o['x-gb-credential'] = 'none';
    o.security = [];
}

const apiKeyOn = (oid: string): DeclarationMutation => (d) => {
    const o = op(d, oid);
    o['x-gb-credential'] = 'bound';
    o.security = [{ session: [] }, { apiKey: [] }];
};

function nestedSecret(d: JsonObject): void {
    obj(sch(d, 'Credential').properties).edge = { type: 'object', properties: { token: { type: 'string', 'x-gb-secret': true } } };
}

const toolOn = (oid: string, name: string, description: string): DeclarationMutation => (d) => {
    op(d, oid)['x-gb-mcp'] = name;
    obj(obj(d.mcp).tools)[name] = { description };
};

function keyMintsAnEdgeTokenElsewhere(d: JsonObject): void {
    const o = clone(op(d, 'createEdgeToken'));
    o.operationId = 'createEdgeTokenForKey';
    o.path = '/v1/edge-tokens/for-keys';
    o.security = [{ apiKey: [] }];
    o['x-gb-credential'] = 'bound';
    o['x-gb-cli'] = 'gb keys edge-token';
    list(d.operations).push(o);
}

function adoptionMovedKeepsOldMaterial(d: JsonObject): void {
    op(d, 'adoptKey').path = '/v1/projects/{projectId}/keys/{keyId}/adopt';
    schemas(d).AdoptionRequest = { type: 'object', additionalProperties: false, required: ['clientKeyProof'], properties: { clientKeyProof: { type: 'string' } } };
}

const withoutIdempotency = (oid: string): DeclarationMutation => (d) => {
    const o = op(d, oid);
    o['x-gb-idempotency'] = 'none';
    pop(o, 'x-gb-idempotency-window');
    dropParameter(o, 'IdempotencyKey');
};

function jobAlwaysOnlyState(d: JsonObject): void {
    sch(d, 'Job').required = ['state'];
    for (const oid of ['getJob', 'edgeGetJob']) op(d, oid)['x-gb-fields-always'] = ['state'];
}

/** Job renamed JobStatus: every pointer to Job, as text, and the schema moved under JobStatus (last among the schemas). */
function renameJob(d: JsonObject): void {
    const text = JSON.stringify(d).split('"#/components/schemas/Job"').join('"#/components/schemas/JobStatus"');
    const nd = JSON.parse(text) as JsonObject;
    const all = schemas(nd);
    const job = all.Job;
    delete all.Job;
    all.JobStatus = job;
    for (const key of Object.keys(d)) delete d[key];
    update(d, nd);
}

function jobRenamedAndLeakingTheBody(d: JsonObject): void {
    renameJob(d);
    obj(sch(d, 'JobStatus').properties).body = { type: 'object' };
}

function jobRenamedOutcomeTakesAMessage(d: JsonObject): void {
    renameJob(d);
    obj(sch(d, 'FailedOutcome').properties).message = { type: 'string' };
}

function internalMaskedIngestMadePublic(d: JsonObject): void {
    const o = op(d, 'internalIngestMasked');
    delete o['x-gb-masked-input'];
    o['x-gb-plane'] = 'core';
    o['x-gb-stability'] = 'preview';
    o['x-gb-credential'] = 'bound';
    o['x-gb-proof'] = 'request';
    o.parameters = [...(Array.isArray(o.parameters) ? o.parameters : []), ref('RequestProof')];
    if (!('x-gb-errors' in o)) o['x-gb-errors'] = ['unauthorized'];
}

function edgeIngestRenamedAcceptsClear(d: JsonObject): void {
    op(d, 'edgeIngestMemory').path = '/v1/projects/{projectId}/spaces/{spaceId}/memory';
    obj(sch(d, 'EdgeIngestRequest').properties).consent = ref('Consent', 'schemas');
}

function adoptionOldKeyUnderTheNewOnesRevokedAt(d: JsonObject): void {
    const adopted = sch(d, 'KeyAdopted');
    const props = obj(adopted.properties);
    delete props.replaced;
    update(props, {
        apiKey: { type: ['string', 'null'], 'x-gb-secret': true }, secretShown: { type: 'boolean' },
        revokedKeyId: { type: 'string' }, revokedAt: { type: 'string', format: 'date-time' },
    });
    adopted.required = [...list(sch(d, 'ApiKey').required), 'apiKey', 'secretShown', 'revokedKeyId', 'revokedAt'];
}

const NO_CREDENTIAL = 'takes no credential, and is not one of the operations without a credential';

const ROLES_V3: Variant[] = [
    declaration('hole_core_ingest_unsealed', 'ROLES', unsealCoreIngest, [onDecl('ingestMemory carries content and is not sealed on the core')]),
    declaration('hole_core_search_unsealed', 'ROLES', unsealCoreSearch, [onDecl('search carries content and is not sealed on the core')]),
    declaration('hole_job_status_anonymous', 'ROLES', anonymousJobStatus, [onDecl(`getJob ${NO_CREDENTIAL}`)]),
    declaration('hole_job_status_anonymous_clean', 'ROLES', anonymousJobStatusClean, [onDecl(`getJob ${NO_CREDENTIAL}`)]),
    declaration('hole_key_emission_anonymous', 'ROLES', anonymousKeyEmission, [onDecl(`createKey ${NO_CREDENTIAL}`)]),
    declaration('hole_edge_job_status_anonymous', 'ROLES', edgeJobStatusAnonymous, [onDecl(`edgeGetJob ${NO_CREDENTIAL}`)]),
    declaration('hole_api_key_emits_keys', 'ROLES', apiKeyOn('createKey'), [onDecl('createKey admits an API key outside the data plane')]),
    declaration('hole_api_key_sets_the_policy', 'ROLES', apiKeyOn('putPolicy'), [onDecl('putPolicy admits an API key outside the data plane')]),
    declaration('hole_nested_secret', 'ROLES', nestedSecret, [onDecl("GET /v1/credentials/current: a secret nested at ['edge.token']")], {
        probe: probe('red', 'gb auth status prints the HTTP response, which now holds edge.token: the canary reaches its stdout'),
    }),
    declaration('hole_mcp_tool_returns_a_key', 'ROLES', toolOn('createKey', 'genesysbrain_create_key', 'Mints an API key.'),
        [at(MCP, "local/genesysbrain_create_key: the tool's outputSchema holds a secret")],
        { adapted: 'the tool\'s description in English ("Mints an API key.")' }),
    declaration('hole_mcp_tool_returns_an_edge_token', 'ROLES', toolOn('createEdgeToken', 'genesysbrain_edge_token', 'Mints an edge credential.'),
        [at(MCP, "local/genesysbrain_edge_token: the tool's outputSchema holds a secret")],
        { adapted: 'the tool\'s description in English ("Mints an edge credential.")' }),
    // the role of the edge token's delivery is the signature of its resolved plaintext, bound to POST /v1/edge-tokens 201,
    // not the schema's name
    declaration('hole_key_mints_an_edge_token_elsewhere', 'ROLES', keyMintsAnEdgeTokenElsewhere, [
        onDecl('createEdgeTokenForKey 201 answers the signature of the delivery of an edge token (gbe_, audience edge-rest), '
            + 'encrypted for the reply key of the body, which only createEdgeToken 201 answers')], {
        probe: probe('green', "the copied route's command projects the plaintext with token omitted: no stdout reveals the role, the gate's to see"),
    }),
    declaration('hole_adoption_moved_keeps_old_material', 'ROLES', adoptionMovedKeepsOldMaterial, [
        onDecl("adoptKey: the adoption takes ['clientKeyProof'], not a new client key and its proof")], {
        probe: probe('green', "the adoption's command follows the moved route and still projects its secret away; its body is the gate's to see"),
    }),
    declaration('hole_app_creation_without_idempotency', 'ROLES', withoutIdempotency('createApp'), [
        onDecl('createApp, a creation, without a required Idempotency-Key')]),
    declaration('hole_adoption_without_idempotency', 'ROLES', withoutIdempotency('adoptKey'), [
        onDecl('adoptKey, a creation, without a required Idempotency-Key')]),
    declaration('hole_job_always_only_state', 'ROLES', jobAlwaysOnlyState, [onDecl('getJob: jobId and state are not always present')]),
    declaration('hole_job_body_under_another_name', 'ROLES', (d) => { obj(sch(d, 'Job').properties).source = { type: 'object' }; }, [
        onDecl("getJob: the job status's properties ['attempts', 'documentId', 'enqueuedAt', 'finishedAt', 'jobId', 'kind', 'laterStages', 'outcome', 'source', 'state', 'version'] are not exactly its fields")], {
        adapted: "the expected line's words in full: its start alone meets as well the line of the gate's closed list of the "
            + "job's fields (tools/surface/roles.ts, JOB_FIELDS), which would stand for this rule with this rule gone",
    }),
    declaration('hole_job_renamed_and_leaking_the_body', 'ROLES', jobRenamedAndLeakingTheBody, [
        onDecl(`GET ${JOB}: the response exposes never-field body`)]),
    declaration('hole_job_renamed_outcome_takes_a_message', 'ROLES', jobRenamedOutcomeTakesAMessage, [
        onDecl('negative control failed-with-a-message validates')]),
    declaration('hole_ingest_marked_safe', 'ROLES', (d) => { op(d, 'ingestMemory')['x-gb-safe'] = true; }, [
        onDecl('ingestMemory declared safe (x-gb-safe)'), at(MCP, 'local/genesysbrain_ingest: readOnlyHint True, not False')]),
    declaration('hole_internal_masked_ingest_made_public', 'ROLES', internalMaskedIngestMadePublic, [
        onDecl('internalIngestMasked, a route that takes content already masked, is not internal and masked')]),
    declaration('hole_problem_back_to_error_form', 'ROLES', (d) => {
        obj(obj(obj(d.components).responses).Problem).content = {
            'application/json': { schema: { type: 'object', required: ['error'], properties: { error: { type: 'string' } } } },
        };
    }, [onDecl("POST /v1/sessions: response 400 is ['application/json'], not application/problem+json")]),
    declaration('hole_window_of_a_job_zero', 'ROLES', (d) => { op(d, 'ingestMemory')['x-gb-idempotency-window'] = { basis: 'job_finished', seconds: 0 }; }, [
        onDecl('the window of a job, 0 s, is shorter than the retention, 86400 s')]),
    declaration('reason_edge_ingest_renamed_accepts_clear', 'ROLES', edgeIngestRenamedAcceptsClear, [
        onDecl("the edge ingest's consent admits ['clear', 'masked'], not masked only")]),
    // the session's use, in the single source
    declaration('d20_admin_write_with_the_data_session', 'ROLES', (d) => { op(d, 'createKey')['x-gb-session-use'] = 'data'; }, [
        onDecl("createKey, an administration write, takes the session use 'data', not admin")]),
    declaration('d20_data_plane_with_the_admin_session', 'ROLES', (d) => { op(d, 'search')['x-gb-session-use'] = 'admin'; }, [
        onDecl("search takes the session use 'admin', not data")]),
    declaration('d20_edge_token_from_any_session', 'ROLES', (d) => { op(d, 'createEdgeToken')['x-gb-session-use'] = 'any'; }, [
        onDecl("createEdgeToken takes the session use 'any', not data")]),
    declaration('d20_no_session_use', 'ROLES', (d) => { pop(op(d, 'putPolicy'), 'x-gb-session-use'); }, [
        onDecl('putPolicy takes a session without x-gb-session-use')]),
    declaration('d20_admin_without_its_code', 'ROLES', (d) => { remove(errors(op(d, 'createKey')), 'admin_session_required'); }, [
        onDecl("createKey wants the administrator's session without admin_session_required")]),
    declaration('d20_admin_session_in_a_file', 'ROLES', (d) => {
        for (const c of list(obj(d.cli).localCommands)) if (obj(c).command === 'gb --admin') obj(c).store = { kinds: ['keychain', 'file-0600'], default: 'keychain' };
    }, [onDecl('cli.localCommands: gb --admin store')]),
    declaration('d20_memory_for_a_key', 'ROLES', (d) => {
        obj(obj(obj(op(d, 'createKey')['x-gb-cli-output'])['201']).store).kinds = ['keychain', 'file-0600', 'memory'];
    }, [onDecl('POST /v1/projects/{projectId}/keys: CLI store')], {
        probe: probe('green', 'the store gains memory: the stdout still omits the secret and says where it went'),
    }),
    declaration('adoption_old_key_under_the_new_ones_revokedAt', 'ROLES', adoptionOldKeyUnderTheNewOnesRevokedAt, [
        onDecl("the adoption's 201 is not a new key with its secret and the old one revoked (replaced: keyId, revokedAt)")], {
        probe: probe('green', "the old key's identity moves to the top of the 201, which is the gate's to see: the secret is still projected away"),
        adapted: "KeyAdopted is one flat object here, not allOf of ApiKey and a member: the model replaced the member's properties "
            + 'with apiKey, secretShown, revokedKeyId and revokedAt, all four required; here KeyAdopted loses replaced and takes the '
            + "same four, beside the key's metadata, required with ApiKey's required names. Its revokedAt is now the old key's "
            + 'instant at the top, the form the variant names (the model\'s merged schema kept ApiKey\'s nullable revokedAt first)',
    }),
];

// ------------------------------------------------------------------------------------------------ the roles (v5)
function swapCode(o: JsonObject, old: string, renamedTo: string): void {
    const codes = errors(o);
    o['x-gb-errors'] = [...codes.filter((c) => c !== old), ...(codes.includes(renamedTo) ? [] : [renamedTo])];
}

function policyRenamedAsData(d: JsonObject): void {
    const o = op(d, 'putPolicy');
    o.operationId = 'setPolicy';
    o['x-gb-session-use'] = 'data';
    swapCode(o, 'admin_session_required', 'data_session_required');
}

function policySwappedWithCredentials(d: JsonObject): void {
    const put = op(d, 'putPolicy');
    const get = op(d, 'getCurrentCredential');
    put.operationId = 'getCurrentCredential';
    get.operationId = 'putPolicy';
    put.security = [{ session: [] }, { apiKey: [] }];
    put['x-gb-credential'] = 'bound';
    put['x-gb-session-use'] = 'any';
    put['x-gb-errors'] = errors(put).filter((c) => c !== 'admin_session_required');
    get.security = [{ session: [] }];
    get['x-gb-credential'] = 'bound-session';
    get['x-gb-session-use'] = 'admin';
    responses(get)['403'] = { $ref: '#/components/responses/Problem' };
    get['x-gb-errors'] = [...errors(get), 'admin_session_required'];
}

function ingestRenamedUnsealed(d: JsonObject): void {
    const o = op(d, 'ingestMemory');
    o.operationId = 'ingestMemoryJson';
    o['x-gb-sealed'] = false;
    delete o['x-gb-sealed-payload'];
    o['x-gb-proof'] = 'request';
    dropParameter(o, 'EnvelopeProof');
    dropParameter(o, 'EndUser');
    params(o).push(ref('RequestProof'));
    o.security = [{ session: [] }];
    o.requestBody = { required: true, content: { 'application/json': { schema: ref('IngestPayload', 'schemas') } } };
}

const grantAdmin = (use: 'data' | 'admin'): DeclarationMutation => (d) => {
    const base = clone(op(d, 'createApp'));
    list(d.operations).push({
        method: 'post', path: '/v1/projects/{projectId}/admins', 'x-gb-plane': 'core', operationId: 'grantAdmin',
        tags: base.tags, summary: "Grants the project's administration to a subject (4-bis/5).",
        security: [{ session: [] }],
        parameters: [ref('ProjectId'), ref('IdempotencyKey'), ref('RequestProof')],
        requestBody: { required: true, content: { 'application/json': { schema: {
            type: 'object', additionalProperties: false, required: ['subject'], properties: { subject: { type: 'string', maxLength: 2048 } },
        } } } },
        responses: {
            201: { description: 'The grant.', content: { 'application/json': { schema: { type: 'object', required: ['subject'], properties: { subject: { type: 'string' } } } } } },
            400: ref('Problem', 'responses'), 401: ref('Problem', 'responses'), 403: ref('Problem', 'responses'), 404: ref('Problem', 'responses'),
        },
        'x-gb-unit': '4-bis/5', 'x-gb-stability': 'planned', 'x-gb-credential': 'bound-session', 'x-gb-sealed': false,
        'x-gb-idempotency': 'required', 'x-gb-idempotency-window': base['x-gb-idempotency-window'],
        'x-gb-cli': false, 'x-gb-mcp': false, 'x-gb-round-trips': '1 statement, 2 round trips',
        'x-gb-errors': ['invalid_request', 'client_proof_missing', 'client_proof_stale', 'client_proof_invalid', 'unbound_credential_edge_only',
            'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', use === 'data' ? 'data_session_required' : 'admin_session_required'],
        'x-gb-proof': 'request', 'x-gb-session-use': use,
    });
};

function keyHandedOver(d: JsonObject): void {
    list(d.operations).push({
        method: 'post', path: '/v1/projects/{projectId}/keys/{keyId}/handovers', 'x-gb-plane': 'core',
        operationId: 'handOverKey', tags: ['keys'], summary: 'Hands the key over to another administrator.',
        security: [{ session: [] }],
        parameters: [ref('ProjectId'), ref('KeyId'), ref('RequestProof')],
        requestBody: { required: true, content: { 'application/json': { schema: {
            type: 'object', additionalProperties: false, required: ['heldBy'], properties: { heldBy: { type: 'string', maxLength: 2048 } },
        } } } },
        responses: {
            200: { description: 'The key, now held by heldBy.', content: { 'application/json': { schema: ref('ApiKey', 'schemas') } } },
            400: ref('Problem', 'responses'), 401: ref('Problem', 'responses'), 403: ref('Problem', 'responses'), 404: ref('Problem', 'responses'),
        },
        'x-gb-unit': '4-bis/1', 'x-gb-stability': 'planned', 'x-gb-credential': 'bound-session', 'x-gb-sealed': false,
        'x-gb-idempotency': 'none', 'x-gb-cli': false, 'x-gb-mcp': false, 'x-gb-round-trips': '1 statement, 2 round trips',
        'x-gb-errors': ['invalid_request', 'client_proof_missing', 'client_proof_stale', 'client_proof_invalid', 'unbound_credential_edge_only',
            'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'key_not_found', 'data_session_required'],
        'x-gb-proof': 'request', 'x-gb-session-use': 'data',
    });
}

function secretInAResponseHeader(d: JsonObject): void {
    obj(responses(op(d, 'listProjects'))['200']).headers = {
        'GB-Edge-Token': { description: 'A gbe_ for the edge, handy for a curl.', schema: { type: 'string', 'x-gb-secret': true } },
    };
}

function jobOpsRenamedBodyUnderAnotherName(d: JsonObject): void {
    op(d, 'getJob').operationId = 'getJobStatus';
    op(d, 'edgeGetJob').operationId = 'edgeGetJobStatus';
    obj(sch(d, 'Job').properties).source = { type: 'object' };
}

function edgeJobRenamedBodyUnderAnotherName(d: JsonObject): void {
    const edge = op(d, 'edgeGetJob');
    edge.operationId = 'edgeGetJobStatus';
    const ej = clone(sch(d, 'Job'));
    obj(ej.properties).source = { type: 'object', description: "the ingest's payload" };
    schemas(d).EdgeJob = ej;
    edge['x-gb-fields-of'] = '#/components/schemas/EdgeJob';
    for (const r of Object.values(responses(edge))) {
        const content = isObject(r) && isObject(r.content) ? r.content : {};
        for (const mt of Object.values(content)) {
            if (isObject(mt) && jsonEqual(mt.schema, { $ref: '#/components/schemas/Job' })) mt.schema = { $ref: '#/components/schemas/EdgeJob' };
        }
    }
}

function appCreationAnswers200WithoutIdempotency(d: JsonObject): void {
    const o = op(d, 'createApp');
    o.parameters = params(o).filter((p) => !jsonEqual(p, ref('IdempotencyKey')) && !jsonEqual(p, ref('DryRun')));
    responses(o)['200'] = { description: 'The app.', content: { 'application/json': { schema: ref('App', 'schemas') } } };
    pop(responses(o), '201');
    o['x-gb-idempotency'] = 'none';
    pop(o, 'x-gb-idempotency-window');
    o['x-gb-errors'] = errors(o).filter((c) => !['idempotency_key_required', 'malformed_idempotency_key', 'idempotency_key_reused'].includes(c as string));
}

const NOT_IN_TABLE = 'is not in the role table';

const ROLES_V5: Variant[] = [
    declaration('v5_policy_renamed_as_data', 'ROLES', policyRenamedAsData, [
        onDecl(`setPolicy ${NOT_IN_TABLE}`), onDecl('operations: putPolicy is in the role table and not declared')]),
    declaration('v5_policy_swapped_with_credentials_api_key', 'ROLES', policySwappedWithCredentials, [
        onDecl('putPolicy is declared at GET /v1/credentials/current on plane core, but the role table binds it')]),
    declaration('v5_ingest_renamed_unsealed', 'ROLES', ingestRenamedUnsealed, [onDecl(`ingestMemoryJson ${NOT_IN_TABLE}`)]),
    declaration('v5_new_grant_admin_as_data', 'ROLES', grantAdmin('data'), [onDecl(`grantAdmin ${NOT_IN_TABLE}`)], {
        adapted: "the new operation's prose in English (summary, description, round trips in the plural); its contract unchanged",
    }),
    declaration('v5_new_grant_admin_as_admin', 'ROLES', grantAdmin('admin'), [onDecl(`grantAdmin ${NOT_IN_TABLE}`)], {
        adapted: "the new operation's prose in English (summary, description, round trips in the plural); its contract unchanged",
    }),
    declaration('v5_key_handed_over_by_data_session', 'ROLES', keyHandedOver, [onDecl(`handOverKey ${NOT_IN_TABLE}`)], {
        adapted: "the new operation's prose in English (summary, description, round trips in the plural); its contract unchanged",
    }),
    declaration('v5_secret_in_a_response_header', 'ROLES', secretInAResponseHeader, [
        onDecl('GET /v1/projects: response 200 carries the secret-like header GB-Edge-Token')], {
        adapted: 'the header\'s description in English ("A gbe_ for the edge, handy for a curl.")',
    }),
    declaration('v5_job_ops_renamed_body_under_another_name', 'ROLES', jobOpsRenamedBodyUnderAnotherName, [onDecl(`getJobStatus ${NOT_IN_TABLE}`)]),
    declaration('v5_edge_job_renamed_body_under_another_name', 'ROLES', edgeJobRenamedBodyUnderAnotherName, [onDecl(`edgeGetJobStatus ${NOT_IN_TABLE}`)], {
        adapted: 'the property\'s description in English ("the ingest\'s payload")',
    }),
    declaration('v5_app_creation_answers_200_without_idempotency', 'ROLES', appCreationAnswers200WithoutIdempotency, [
        onDecl('createApp, a creation, without a required Idempotency-Key')], { adapted: 'the response\'s description in English ("The app.")' }),
    declaration('v5_local_login_admin', 'ROLES', (d) => {
        list(obj(d.cli).localCommands).push({
            command: 'gb auth login --admin',
            description: "the administrator's session, minted with use admin and kept in the keychain for the commands after",
        });
    }, [onDecl('cli.localCommands: local commands')], { adapted: "the local command's description in English" }),
    // and the exchange's closure, a local command's calls and the login's store by use
    declaration('v5_closure_not_in_the_exchange', 'ROLES', (d) => { pop(obj(sch(d, 'SessionExchange').properties), 'closeCompromise'); }, [
        onDecl('the exchange does not declare the closure of a compromise')], { g0Admitted: SERVED_REFUSES, adapted: SERVED_REFUSES_WHY }),
    declaration('v5_local_command_calls_the_surface', 'ROLES', (d) => {
        for (const c of list(obj(d.cli).localCommands)) if (obj(c).command === 'gb init') obj(c).calls = 'createKey';
    }, [onDecl('local command gb init calls the surface or stores a secret')]),
    declaration('v5_admin_session_by_use_in_the_login_projection', 'ROLES', (d) => {
        obj(obj(obj(op(d, 'createSession')['x-gb-cli-output'])['201']).store).byUse = { data: ['keychain', 'file-0600'], admin: ['memory'] };
    }, [onDecl('POST /v1/sessions: CLI store by use')]),
];

// ------------------------------------------------------------------------------------------------ on an emission only
const EMISSION_ONLY: Variant[] = [
    emission('core_op_in_the_edge_document', 'EMISSION_ONLY', EDGE, (doc, honest) => {
        const paths = obj(doc.paths);
        const item = obj(paths[KEYS] ?? (paths[KEYS] = {}));
        item.post = clone(pathOp(honest[CORE], KEYS, 'post'));
    }, [at(EDGE, 'POST /v1/projects/{projectId}/keys: x-gb-plane core in the edge document')]),
    emission('edge_op_in_the_core_document', 'EMISSION_ONLY', CORE, (doc, honest) => {
        obj(obj(doc.paths)['/v1/projects/{projectId}/search']).post = clone(pathOp(honest[EDGE], '/v1/projects/{projectId}/search', 'post'));
    }, [at(CORE, 'POST /v1/projects/{projectId}/search: x-gb-plane edge in the core document')]),
    emission('global_servers_back', 'EMISSION_ONLY', CORE, (doc) => { list(doc.servers).push({ url: 'https://edge.{domain}' }); }, [
        at(CORE, "servers ['https://api.{domain}', 'https://edge.{domain}'] are not the plane's ['https://api.{domain}']")]),
    emission('tool_without_an_operation', 'EMISSION_ONLY', MCP, (doc) => {
        list(doc.tools).push({ name: 'genesysbrain_delete', server: 'hosted', operations: [], inputSchema: { type: 'object' } });
    }, [at(MCP, 'tool genesysbrain_delete on server hosted maps to no declared operation')]),
    emission('command_without_its_entry', 'EMISSION_ONLY', CLI, (doc) => {
        doc.commands = list(doc.commands).filter((c) => obj(c).command !== 'gb jobs get');
    }, [at(CLI, 'lacks command gb jobs get of operation getJob')]),
    // the 201 of POST /v1/edge-tokens is the encrypted reply, and the token is in its plaintext; the CLI that prints the
    // secret prints the decrypted plaintext
    emission('cli_prints_the_http_secret', 'EMISSION_ONLY', CLI, (doc) => {
        for (const c of list(doc.commands)) {
            if (obj(c).command !== 'gb auth edge-token') continue;
            obj(c).outputs = [{
                status: '201', kind: 'decrypted', mediaType: 'application/json',
                from: `${CORE}#/paths/~1v1~1edge-tokens/post/responses/201/content/application~1json/schema`,
                reply: { profile: 'gbcrep/1', replyKey: { in: 'body', property: 'replyKey' } },
                schema: `${CORE}#/paths/~1v1~1edge-tokens/post/responses/201/x-gb-reply/plaintext`,
            }];
        }
    }, [at(CLI, "gb auth edge-token: output 201 prints the decrypted plaintext, which carries the secret(s) ['token']")], {
        probe: probe('red', 'the output decrypted prints the plaintext, with the token'),
    }),
    emission('cli_admin_write_outside_gb_admin', 'EMISSION_ONLY', CLI, (doc) => {
        for (const c of list(doc.commands)) if (obj(c).command === 'gb keys create') obj(c).session = 'data';
    }, [at(CLI, "gb keys create: session 'data' is not the operation's use 'admin'")]),
];

/** The 115, in their list's order. */
export const MUTATIONS: readonly Variant[] = [...NINE_VARIANTS, ...EIGHT, ...NEW, ...ROLES_V3, ...ROLES_V5, ...EMISSION_ONLY];
