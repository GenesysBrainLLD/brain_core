// THE GATE'S OWN VARIANTS OF ITS CONDITIONS: one for each condition of the gate that, mutated alone -- a part of it
// negated, a branch taken away, every for some, && for ||, a bound halved, a set narrowed --, leaves every other suite of
// the gate green. Each is red for its condition's reason: it expects the line the condition prints, so that the condition
// mutated leaves the variant without its reason. Its origin names the condition, as `<file>:<line> c: <the condition>`,
// by the line it has as the variant is written. Two such conditions no variant can reach, and none is written for them:
//   rules.ts, a POST in exactly one of the three lists of the POSTs: the lists are the gate's own (roles.ts), and no
//     operationId is in two of them, so that "in no list" and "not in exactly one" are the same for every declaration;
//   jsonSchema.ts, uniqueItems: the gate validates the worker's outcomes alone (rules.ts, checkOutcome), data no variant
//     changes, and none of them repeats an item in a list, so that uniqueItems never finds a repeat to refuse.

import { DECLARATION } from './names.ts';
import { CLI, JOB, SEARCH, beforeH3, clone, list, obj, op, pop, prop, ref, sch, schemas } from './helpers.ts';
import type { DeclarationMutation, EmissionMutation, EmissionName, Expected, JsonObject, ProbeExpectation, Variant } from './types.ts';

const SERVED: EmissionName = 'openapi-served.json';

const at = (source: string, message: string): Expected => ({ source, message });
const onDecl = (message: string): Expected => at(DECLARATION, message);

const PROJECTS = 'GET /v1/projects';
const GET_JOB = `GET ${JOB}`;

/** The probe's expectation on a variant that changes the CLI's view where the probe reads it, as both probes judge it. */
const probe = (verdict: 'red' | 'green', why: string): { probe: ProbeExpectation } => ({ probe: { verdict, from: 'port', why } });

/** A variant of the gate's own: the condition it is for, by its file and line, and its words. */
function condition(site: string, words: string, id: string, mutate: DeclarationMutation, expect: readonly Expected[], note: string,
    extra: Partial<Pick<Variant, 'probe'>> = {}): Variant {
    return { id, origin: { file: 'port', name: `${site} c: ${words}` }, target: 'declaration', mutate, expect, note, ...extra };
}

function conditionOnEmission(site: string, words: string, id: string, target: EmissionName, mutate: EmissionMutation, expect: readonly Expected[], note: string,
    extra: Partial<Pick<Variant, 'probe'>> = {}): Variant {
    return { id, origin: { file: 'port', name: `${site} c: ${words}` }, target, mutate, expect, note, ...extra };
}

const params = (o: JsonObject) => list(o.parameters, 'parameters');
const responses = (o: JsonObject): JsonObject => obj(o.responses, 'responses');

/** A command's output of the CLI's view, by the command's name and the output's status. */
function output(cli: JsonObject, command: string, status: string): JsonObject {
    const c = list(cli.commands, 'commands').map((x) => obj(x, 'a command')).find((x) => x.command === command);
    const found = list(obj(c, `the command ${command}`).outputs, 'outputs').map((x) => obj(x, 'an output')).find((x) => x.status === status);
    return obj(found, `the output ${status} of ${command}`);
}

export const PORT_CONDITIONS: readonly Variant[] = [
    condition('rules.ts:1012', 'every never-field of a job', 'port_condition_job_without_one_of_its_never_fields',
        (d) => { op(d, 'getJob')['x-gb-never-fields'] = ['body', 'request', 'content']; },
        [onDecl(`${GET_JOB}: returns a Job without x-gb-never-fields ['body', 'content', 'payload', 'request']`)],
        "the job status names three of the four never-fields: some of them is not every one"),
    condition('rules.ts:508', "a job's window shorter than the retention", 'port_condition_ingest_window_half_the_retention',
        (d) => { obj(op(d, 'ingestMemory')['x-gb-idempotency-window'], 'the window').seconds = 43200; },
        [onDecl('POST /v1/projects/{projectId}/spaces/{spaceId}/memories: the window of a job, 43200 s, is shorter than the retention, 86400 s')],
        "the ingest's window, half a day, below the job's retention by its whole and at half of it"),
    condition('rules.ts:508', "a job's window shorter than the retention", 'port_condition_ingest_window_a_second_short_of_the_retention',
        (d) => { obj(op(d, 'ingestMemory')['x-gb-idempotency-window'], 'the window').seconds = 86399; },
        [onDecl('POST /v1/projects/{projectId}/spaces/{spaceId}/memories: the window of a job, 86399 s, is shorter than the retention, 86400 s')],
        "the ingest's window one second short of the job's retention: the bound itself, which a comparison weakened by a "
            + 'second lets through'),
    condition('roles.ts:43', "a secret's name without case, underscores and dashes", 'port_condition_projects_with_an_api_key_dashed',
        (d) => { obj(sch(d, 'Project').properties, "the project's properties")['Api-Key'] = { type: 'string' }; },
        [onDecl(`${PROJECTS}: property data[].Api-Key of response 200 looks like a secret but has no x-gb-secret`)],
        'a name of a secret written with a dash and capitals, without the marker: Api-Key is apiKey',
        probe('red', 'gb projects list prints the response whole, which now holds data[].Api-Key: its canary reaches the stdout')),
    condition('rules.ts:435', 'a reply key in the body under a required request proof', 'port_condition_edge_token_proof_not_required',
        (d) => {
            const o = op(d, 'createEdgeToken');
            o.parameters = params(o).map((p) => (obj(p).$ref === '#/components/parameters/RequestProof'
                ? { name: 'GB-Request-Proof', in: 'header', required: false, description: 'The request proof.', schema: { type: 'string' } } : p));
        },
        [onDecl('POST /v1/edge-tokens: the reply key of response 201 comes from the body, which no required GB-Request-Proof covers (bh)')],
        "the edge token's request proof there and not required: the reply key comes from a body no proof is sure to cover"),
    condition('rules.ts:487', 'a header named like an API key', 'port_condition_projects_answer_an_api_key_header',
        (d) => { obj(responses(op(d, 'listProjects'))['200'], 'response 200').headers = { 'X-Api-Key': { description: 'A key.', schema: { type: 'string' } } }; },
        [onDecl(`${PROJECTS}: response 200 carries the secret-like header X-Api-Key`)],
        'a response header named like an API key: a secret travels at the top of a secret operation\'s body alone'),
    condition('rules.ts:635', 'problem+json on a 4xx and on a 5xx', 'port_condition_projects_unavailable_in_json',
        (d) => {
            responses(op(d, 'listProjects'))['503'] = { description: 'Unavailable.', content: { 'application/json': { schema: { type: 'object' } } } };
        },
        [onDecl(`${PROJECTS}: response 503 is ['application/json'], not application/problem+json`)],
        'a 503 answered in plain JSON: a 5xx is a problem as a 4xx is'),
    condition('rules.ts:825', "a dry run's result without a secret", 'port_condition_dry_run_answers_a_secret',
        (d) => { obj(sch(d, 'DryRunResult').properties, "the dry run's properties").wouldAccept = { type: 'boolean', const: true, 'x-gb-secret': true }; },
        [onDecl('POST /v1/projects/{projectId}/apps: dryRun without a 200 response of DryRunResult')],
        "the dry run's result, { wouldAccept: true }, its member marked a secret: by its structure it is not the dry run's",
        probe('red', "the dry run's 200, which gb apps create and gb keys create print whole, marks a secret the projection cannot represent")),
    condition('rules.ts:929', "the adoption's replaced with keyId and revokedAt", 'port_condition_adoption_replaced_without_its_revocation',
        (d) => { prop(sch(d, 'KeyAdopted'), 'replaced').required = ['keyId']; },
        [onDecl("POST /v1/projects/{projectId}/keys/{keyId}/adoptions: the adoption's 201 is not a new key with its secret and the old one revoked (replaced: keyId, revokedAt)")],
        'the old key replaced without the time of its revocation: one of the two is not both',
        probe('green', "the adoption's stdout loses the revocation's time, which is the gate's to see: its secret is still projected away")),
    condition('rules.ts:908', "the edge search's consent exactly masked and clear", 'port_condition_edge_search_consents_to_more',
        (d) => { list(prop(sch(d, 'Consent'), 'mode').enum).push('raw'); },
        [onDecl(`POST ${SEARCH}: the edge search's consent admits ['clear', 'masked', 'raw'], not masked and clear`)],
        "the edge search's consent admitting a mode beyond masked and clear: more is not the same"),
    condition('rules.ts:818', 'x-gb-errors on every public operation', 'port_condition_edge_job_without_its_errors',
        (d) => { pop(op(d, 'edgeGetJob'), 'x-gb-errors'); },
        [onDecl(`${GET_JOB}: public operation without x-gb-errors`), at('openapi-edge.json', `${GET_JOB}: public operation without x-gb-errors`)],
        "the edge's job status without its codes: the edge is public as the core is"),
    condition('rules.ts:552', 'a secret answered by a secret operation alone', 'port_condition_app_creation_answers_a_secret',
        (d) => { obj(sch(d, 'App').properties, "the app's properties").secret = { type: 'string', 'x-gb-secret': true }; },
        [onDecl("POST /v1/projects/{projectId}/apps: createApp answers a secret ['secret'], and is not one of the secret operations")],
        "an app's creation answering a secret: a creation is not a secret operation",
        probe('red', "the app, which gb apps create and gb apps get print whole, holds a secret: its canary reaches the stdout")),
    conditionOnEmission('views.ts:166', "a projection's stdout without the names it omits", 'port_condition_key_stdout_keeps_a_name_it_omits', CLI,
        (cli) => { list(output(cli, 'gb keys create', '201').omit, 'omit').push('name'); },
        [at(CLI, 'gb keys create: CLI stdout of 201 exposes the secret name')],
        "the key's projection omits its name and prints it: the stdout is held to what the projection omits, beside the secrets",
        probe('green', "the stdout the projection declares holds no secret, and the probe reads it whole: the name omitted and printed is the gate's to see")),
    condition('gate.ts:162', 'served: no proof of H3 required before H3, the envelope\'s too', 'port_condition_logout_requires_the_envelope_proof',
        (d) => { beforeH3(d); params(op(d, 'deleteCurrentSession')).push(ref('EnvelopeProof')); },
        [at(SERVED, "DELETE /v1/sessions/current: deleteCurrentSession requires GB-Envelope-Proof before H3 is built")],
        'the logout, built, asks the envelope proof, which no x-gb-since leaves for H3: the served document asks it before H3'),
    condition('gate.ts:164', "served: no proof of H3 declared before H3, the envelope's too", 'port_condition_surface_under_the_envelope_proof',
        (d) => { beforeH3(d); op(d, 'getSurface')['x-gb-proof'] = 'envelope'; },
        [at(SERVED, "GET /v1/openapi.json: getSurface declares x-gb-proof 'envelope' before H3 is built")],
        "the surface, built, said to take the envelope's proof: the served document declares H3's proof before H3"),
    condition('jsonSchema.ts:322', 'oneOf matched by exactly one branch', 'port_condition_success_in_two_branches',
        (d) => {
            const success = sch(d, 'SucceededOutcome');
            schemas(d).SucceededOutcome = { oneOf: [clone(success), clone(success)], description: 'succeeded: twice over.' };
        },
        [onDecl('#/components/schemas/JobOutcome: worker branch succeeded-written (services/core/src/repositories/documentStages.ts, runStage) does not validate against the succeeded outcome: $: matches 2 branches of oneOf, not one')],
        'a success that two branches of a oneOf accept: one of them, not at least one'),
];
