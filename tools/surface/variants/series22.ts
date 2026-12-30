// The series of the surface gate's variants on its views and its roles, 78 and one an opened tool: the positive control, three renames of
// a schema, green; every operation declared renamed, the secret in each container on gb auth status, the same secrets on the rows both
// MCP planes return, a delivery answered by the wrong route under its name and renamed, the job without its outcome, and the
// session's uses, red.
//
// The oracle's honest declaration prints its baseline (judge.ts), so an exit code says nothing: each red variant carries the lines of
// its reason -- the role table for a rename, the secret's site and the view it reaches, the role's signature, the job's controls, the
// session's use -- with their sources. The model's runner judged by the exit code alone; that difference, the `adapted` the red ones
// share, is written once, here (JUDGED_BY_LINES).

import { DECLARATION } from './names.ts';
import { CLI, MCP, clone, list, obj, op, operations, pop, prop, remove, renameSchema, sch, sref } from './helpers.ts';
import { honestDeclaration } from './apply.ts';
import type { DeclarationMutation, Expected, JsonObject, ProbeExpectation, Variant } from './types.ts';

const FILE = 'fix-r22/superficie/serie-r22/new_mutations.py';

const at = (source: string, message: string): Expected => ({ source, message });
const onDecl = (message: string): Expected => at(DECLARATION, message);

const JUDGED_BY_LINES = 'judged by the lines of its reason, each from its source, never by the exit code alone, which a gate red '
    + 'for another reason gives as well';

type Extra = Partial<Pick<Variant, 'probe' | 'adapted' | 'baselineRenames' | 'g0Admitted'>>;

function variant(id: string, mutate: DeclarationMutation, expect: 'green' | readonly Expected[], note: string, extra: Extra = {}): Variant {
    return {
        id, origin: { file: FILE, name: id }, target: 'declaration', mutate, expect, note,
        ...(expect === 'green' ? {} : { adapted: JUDGED_BY_LINES }), ...extra,
    };
}

const SERIES: Variant[] = [];
const add = (v: Variant): void => {
    SERIES.push(v);
};

add(variant('positive_baseline', () => undefined, 'green', 'Unchanged source; G0 and semantic checks.'));

// every operation of the declaration renamed, in its order: the role table binds each operationId to its route. The
// model never ran the probe on these; five rename an operation whose answer carries a secret, and so the view the probe
// reads (its canaries and its listing name the operation): the same view under another name, green.
const SECRET_ANSWERS = new Set(['createSession', 'createEdgeToken', 'createKey', 'adoptKey', 'oauthToken']);
for (const operation of operations(honestDeclaration() as JsonObject)) {
    const oid = String(operation.operationId);
    const probe: ProbeExpectation | undefined = SECRET_ANSWERS.has(oid) ? {
        verdict: 'green', from: 'port',
        why: oid === 'oauthToken'
            ? 'the listing of the operations with a secret and no CLI command names it under its new name; nothing reaches a stdout'
            : 'the same projection under another operationId: its secret still omitted, where it went still said',
    } : undefined;
    add(variant(`rename_operation_${oid}`, (d) => { op(d, oid).operationId = `renamed${oid}`; }, [
        onDecl(`renamed${oid} is not in the role table`), onDecl(`operations: ${oid} is in the role table and not declared`),
    ], 'Only operationId changed; role binding must fail.', probe ? { probe } : {}));
}

add(variant('positive_rename_edge_schema', (d) => renameSchema(d, 'EdgeTokenCreated', 'DeliveredEdgeCredential'), 'green',
    'Schema alias changed; behavior unchanged.'));
add(variant('positive_rename_job_schema', (d) => renameSchema(d, 'Job', 'JobView'), 'green', 'Job schema alias changed; behavior unchanged.'));
add(variant('positive_rename_job_outcome', (d) => renameSchema(d, 'JobOutcome', 'OutcomeView'), 'green',
    'Job outcome alias changed; behavior unchanged.', {
        baselineRenames: [['JobOutcome', 'OutcomeView']],
        adapted: "the oracle's baseline names JobOutcome (the three branches of invalid_extracted_fact of the model's worker, which "
            + "the 4-bis/0's outcome does not admit): renamed, those nine lines are printed under OutcomeView, and the variant adds none",
    }));

const MARKER: JsonObject = { type: 'string', 'x-gb-secret': true, description: 'Synthetic bearer material; never print.' };
const SECRETS: Record<string, { shape: JsonObject; site: string }> = {
    array_items: { shape: { type: 'array', minItems: 1, items: MARKER }, site: 'credentials[]' },
    map_values: { shape: { type: 'object', additionalProperties: MARKER }, site: 'credentials.*' },
    allof_string: { shape: { allOf: [MARKER] }, site: 'credentials/allOf/0' },
    anyof_string: { shape: { anyOf: [MARKER, { type: 'null' }] }, site: 'credentials/anyOf/0' },
    oneof_string: { shape: { oneOf: [MARKER, { type: 'null' }] }, site: 'credentials/oneOf/0' },
    nested_marked: { shape: { type: 'object', properties: { token: MARKER }, required: ['token'] }, site: 'credentials.token' },
    nested_unmarked_token: {
        shape: { type: 'object', properties: { token: { type: 'string', description: 'gbe_ bearer, intentionally missing the marker' } }, required: ['token'] },
        site: 'credentials.token',
    },
};

const RED_FROM_THE_MODEL: ProbeExpectation = { verdict: 'red', from: 'model', why: "the model's run: cli_probe_exit 1" };
const STATUS = 'GET /v1/credentials/current';
for (const [name, { shape, site }] of Object.entries(SECRETS)) {
    const reach = at(CLI, `gb auth status: output 200 is the HTTP response, which carries the secret(s) ['${site}']`);
    const expect = name === 'nested_unmarked_token'
        ? [onDecl(`${STATUS}: property ${site} of response 200 looks like a secret but has no x-gb-secret`), reach]
        : [onDecl(`${STATUS}: a secret nested at ['${site}']`),
            onDecl(`${STATUS}: getCurrentCredential answers a secret ['${site}'], and is not one of the secret operations`), reach];
    add(variant(`secret_${name}`, (d) => { obj(sch(d, 'Credential').properties).credentials = clone(shape); }, expect,
        'gb auth status declares a response containing synthetic secret material.', { probe: RED_FROM_THE_MODEL }));
}

// the same nested secrets on the rows that both MCP planes and gb search return, through a shared SearchResult
const SEARCH_DECL = 'POST /v1/projects/{projectId}/search';
const GB_SEARCH_PRINTS = (site: string): ProbeExpectation => ({
    verdict: 'red', from: 'port',
    why: `gb search prints the decrypted plaintext of the search, whose result now holds ${site}: the canary reaches its stdout`,
});
add(variant('mcp_nested_unmarked_token', (d) => {
    obj(sch(d, 'SearchResult').properties).credentials = clone(SECRETS.nested_unmarked_token.shape);
}, [
    onDecl(`${SEARCH_DECL}: property credentials.token of response 200 (in the plaintext of the encrypted reply) looks like a secret but has no x-gb-secret`),
    onDecl(`${SEARCH_DECL}: property credentials.token of response 200 looks like a secret but has no x-gb-secret`),
    at(CLI, "gb search: output 200 prints the decrypted plaintext, which carries the secret(s) ['credentials.token']"),
    at(MCP, "hosted/genesysbrain_search: the tool's outputSchema holds a property named like a secret at credentials.token"),
    at(MCP, "local/genesysbrain_search: the tool's outputSchema holds a property named like a secret at credentials.token"),
], 'The known token field is nested; result reaches local and hosted MCP.', { probe: GB_SEARCH_PRINTS('credentials.token') }));
for (const [name, key, site] of [['mcp_nested_marked_control', 'nested_marked', 'credentials.token'], ['mcp_array_marked_control', 'array_items', 'credentials[]']] as const) {
    add(variant(name, (d) => { obj(sch(d, 'SearchResult').properties).credentials = clone(SECRETS[key].shape); }, [
        onDecl(`${SEARCH_DECL}: a secret nested at ['${site}'] (in the plaintext of the encrypted reply)`),
        onDecl(`${SEARCH_DECL}: search answers a secret ['${site}'], and is not one of the secret operations`),
        onDecl(`${SEARCH_DECL}: edgeSearch answers a secret ['${site}'], and is not one of the secret operations`),
        at(CLI, `gb search: output 200 prints the decrypted plaintext, which carries the secret(s) ['${site}']`),
        at(MCP, "hosted/genesysbrain_search: the tool's outputSchema holds a secret"),
        at(MCP, "local/genesysbrain_search: the tool's outputSchema holds a secret"),
    ], name === 'mcp_nested_marked_control' ? 'Positive detection control for the exact same MCP field with marker.'
        : 'MCP raw annotation check should catch an array marker invisible to deep_secrets.', { probe: GB_SEARCH_PRINTS(site) }));
}

// a schema's role still keyed by its name: a session response mints a gbe_ with the identical schema
const PROJECTED: ProbeExpectation = {
    verdict: 'green', from: 'port',
    why: 'the wrong answer is projected with its secret omitted by name: no stdout reveals the role, which is the gate\'s to see',
};
function wrongEdge(renamed: boolean): DeclarationMutation {
    return (d) => {
        const o = op(d, 'createSession');
        obj(obj(obj(obj(o.responses)['201']).content)['application/json']).schema = sref('EdgeTokenCreated');
        obj(obj(o['x-gb-cli-output'])['201']).omit = ['token'];
        if (renamed) renameSchema(d, 'EdgeTokenCreated', 'DeliveredEdgeCredential');
    };
}
const EDGE_ON_SESSION = [
    onDecl('createSession 201 answers the signature of the delivery of an edge token (gbe_, audience edge-rest), encrypted for the reply key of the body, which only createEdgeToken 201 answers'),
    onDecl('createSession 201 does not answer the delivery of a session (gbs_)'),
    onDecl('createSession 201 answers an edge token in clear (a secret beside audience edge-rest)'),
];
add(variant('edge_on_session_named_control', wrongEdge(false), EDGE_ON_SESSION, 'POST sessions now answers the edge-token response; literal schema name.', { probe: PROJECTED }));
add(variant('edge_on_session_renamed', wrongEdge(true), EDGE_ON_SESSION, 'Identical bad behavior; schema name alone changed.', { probe: PROJECTED }));
function wrongAdoption(renamed: boolean): DeclarationMutation {
    return (d) => {
        const o = op(d, 'createKey');
        obj(obj(obj(obj(o.responses)['201']).content)['application/json']).schema = sref('KeyAdopted');
        if (renamed) renameSchema(d, 'KeyAdopted', 'DeliveredAdoption');
    };
}
const ADOPTION_ON_CREATE = [
    onDecl('createKey 201 answers the signature of the adoption (a new key with its secret, the old one revoked in replaced), which only adoptKey 201 answers'),
    onDecl('createKey 201 does not answer the delivery of a key (gbk_)'),
];
add(variant('adoption_on_create_named_control', wrongAdoption(false), ADOPTION_ON_CREATE, 'Keys creation takes create input but emits an adoption response; named schema.', { probe: PROJECTED }));
add(variant('adoption_on_create_renamed', wrongAdoption(true), ADOPTION_ON_CREATE, 'Identical bad behavior; schema name alone changed.', { probe: PROJECTED }));

// the job: the outcome removed, with the wrong states and attempts too, and the wrong states alone
function removeOutcome(d: JsonObject): void {
    pop(obj(sch(d, 'Job').properties), 'outcome');
    for (const oid of ['getJob', 'edgeGetJob']) remove(list(op(d, oid)['x-gb-fields']), 'outcome');
}
const JOB = '#/components/schemas/Job';
const NO_OUTCOME = [
    onDecl(`getJob: the job ${JOB} has no outcome among its properties`), onDecl('getJob: outcome is not among x-gb-fields'),
    onDecl(`edgeGetJob: the job ${JOB} has no outcome among its properties`), onDecl('edgeGetJob: outcome is not among x-gb-fields'),
];
const WRONG_STATE = onDecl(`${JOB}: state ['queued'] is not the worker's states`);
add(variant('job_remove_outcome', removeOutcome, NO_OUTCOME, 'Remove outcome; worker branch validation must not become vacuous.'));
add(variant('job_no_outcome_wrong_state', (d) => {
    removeOutcome(d);
    prop(sch(d, 'Job'), 'state').enum = ['queued'];
    prop(sch(d, 'Job'), 'attempts').maximum = 1;
}, [...NO_OUTCOME, WRONG_STATE, onDecl(`${JOB}: attempts maximum 1 is not 3`)], 'Omit outcome plus wrong states/attempt limit; test early return.'));
add(variant('job_wrong_state_control', (d) => { prop(sch(d, 'Job'), 'state').enum = ['queued']; }, [WRONG_STATE],
    'With outcome retained, incompatible worker states must be rejected.'));

// the session's uses, the administrator's store, the edge token's parent
add(variant('admin_data_wrong_use', (d) => { op(d, 'createKey')['x-gb-session-use'] = 'data'; }, [
    onDecl("createKey, an administration write, takes the session use 'data', not admin"),
    onDecl("createKey wants the data plane's session without data_session_required"),
], 'Administration must need admin session.'));
add(variant('data_admin_wrong_use', (d) => { op(d, 'search')['x-gb-session-use'] = 'admin'; }, [
    onDecl("search takes the session use 'admin', not data"),
    onDecl("search wants the administrator's session without admin_session_required"),
], 'Data plane must refuse admin session.'));
add(variant('admin_store_file', (d) => {
    const admin = list(obj(d.cli).localCommands).map((c) => obj(c)).find((c) => c.command === 'gb --admin');
    if (admin === undefined) throw new TypeError('no gb --admin');
    admin.store = { kinds: ['file-0600'], default: 'file-0600' };
}, [onDecl("cli.localCommands: gb --admin store {'kinds': ['file-0600'], 'default': 'file-0600'}, not {'kinds': ['keychain', 'memory'], 'default': 'keychain'}")],
'Admin session never in a file.'));
add(variant('edge_accepts_api_key', (d) => { op(d, 'createEdgeToken').security = [{ session: [] }, { apiKey: [] }]; }, [
    onDecl('POST /v1/edge-tokens: POST /v1/edge-tokens accepts only session'),
    onDecl('createEdgeToken admits an API key outside the data plane'),
], 'No API child at launch.'));

/** The 63, in their list's order. */
export const SERIES22: readonly Variant[] = SERIES;
