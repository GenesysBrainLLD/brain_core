// The surface's gate (tools/surface/gate.ts) on cases of its own: the honest surface green, then the document the core
// serves -- its own rules, each red for its reason, and the units' permission it is checked under --, the boundary's
// common response on every source that holds it, and an emission edited by hand, whichever it is. The variants, each
// red for its reason, are tools/surface/variants.test.ts; the CLI's probe, which shares nothing with the gate,
// tools/surface/cliProbe.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPENED_TOOL_NAMES, toolOperationId } from '../../packages/masker-wire/src/tools.ts';
import { BOUNDARY_CODES, canonical, describe, EDGE_CODES, EMISSIONS, EMISSIONS_DIRECTORY, SURFACE, type DeclarationDocument } from '../../packages/surface/src/index.ts';
import { emissionBuilders } from '../../packages/surface/src/emission.ts';
import { checkTree } from './check.ts';
import { writeEmissions } from './emission.ts';
import { CLIENT_PROBLEMS, CLIENT_STEPS, MCP_REFUSALS, PROBLEMS, TOOL_REFUSALS } from '../../packages/surface/src/problems.ts';
import { checkSurface, REFUSALS, type Refusals } from './gate.ts';
import { isObject, pyRepr, type JsonObject } from './jsonSchema.ts';
import { before4bis1, beforeH3 } from './variants/helpers.ts';
import { WORKER_OUTCOMES } from './workerOutcomes.ts';

const HONEST = describe(SURFACE);

type Mutable = { operations: JsonObject[]; built: string[] } & JsonObject;
const operation = (d: Mutable, id: string): JsonObject => {
    const found = d.operations.find((o) => o.operationId === id);
    assert.ok(found, id);
    return found;
};

/**
 * The emissions of a declaration, as ./tools/emit-surface would leave them committed: each emitted again, and one the
 * emitter refuses -- the served document of a declaration its projection refuses -- left as the honest one: `world`'s,
 * where the change is planted in a world before a unit (variants/helpers.ts), whose committed documents are its own.
 */
const emissionsOf = (declaration: DeclarationDocument, world: DeclarationDocument = HONEST): Record<string, string> => {
    const builders = emissionBuilders(declaration);
    const honest = emissionBuilders(world);
    return Object.fromEntries(EMISSIONS.map((name) => {
        try {
            return [name, canonical(builders[name]())];
        } catch {
            return [name, canonical(honest[name]())];
        }
    }));
};

/**
 * The gate's problems for the declaration `mutate` makes of the honest one, its emissions emitted again from it, and
 * then `edit` applied by hand to the committed served document; each mutation asserted to have changed something.
 */
function problemsOf(mutate: (d: Mutable) => void, edit?: (served: JsonObject) => void): readonly string[] {
    const declaration = structuredClone(HONEST) as Mutable;
    mutate(declaration);
    const committed = emissionsOf(declaration);
    if (edit !== undefined) {
        const served = JSON.parse(committed['openapi-served.json']) as JsonObject;
        edit(served);
        const edited = canonical(served);
        assert.notEqual(edited, committed['openapi-served.json'], 'the hand edit changed the served document');
        committed['openapi-served.json'] = edited;
    } else {
        assert.notDeepEqual(declaration, HONEST, 'the mutation changed the declaration');
    }
    return checkSurface({ declaration, committed, outcomes: WORKER_OUTCOMES });
}

const JOB = '/v1/projects/{projectId}/jobs/{jobId}';

test('the honest surface holds its contract: no problem, on the committed tree and on the declaration emitted afresh', () => {
    assert.deepEqual(checkTree(), []);
    assert.deepEqual(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes: WORKER_OUTCOMES }), []);
});

test('an emission edited by hand is red, whichever it is, and so is one missing, and one that is no JSON', () => {
    const honest = emissionsOf(HONEST);
    for (const name of EMISSIONS) {
        const committed = { ...honest, [name]: `${honest[name]} ` };
        assert.ok(checkSurface({ declaration: HONEST, committed, outcomes: WORKER_OUTCOMES }).includes(`G0: ${name} is not the emission of the declaration (first difference at byte ${honest[name].length})`), name);
        const { [name]: _missing, ...without } = honest;
        assert.ok(checkSurface({ declaration: HONEST, committed: without, outcomes: WORKER_OUTCOMES }).includes(`G0: ${name} is missing`), `${name} missing`);
        // A file on disk that does not parse, which no variant can write -- each emits its documents as canonical JSON.
        const broken = checkSurface({ declaration: HONEST, committed: { ...honest, [name]: '{"format": ' }, outcomes: WORKER_OUTCOMES });
        assert.ok(broken.some((line) => line.startsWith(`${name}: does not load: `)), `${name} no JSON: ${broken.join(' | ')}`);
    }
});

test('a planned operation served is red: one the served document holds by hand, and one its declaration serves before its unit is built', () => {
    // In before4bis1's world (variants/helpers.ts), whose list of the projects is planned.
    const edited = problemsOf(before4bis1, (served) => {
        (served.paths as JsonObject)['/v1/projects'] = { get: { operationId: 'listProjects', 'x-gb-stability': 'planned', responses: { '200': { description: 'A page.' } } } };
    });
    assert.ok(edited.includes('openapi-served.json: GET /v1/projects: listProjects is planned, and served: an operation is served once its unit is built'), edited.join('\n'));
    assert.ok(edited.includes('openapi-served.json: GET /v1/projects: listProjects is served as planned'));
    assert.ok(edited.some((line) => line.startsWith('G0: openapi-served.json is not the emission')));
    const early = problemsOf((d) => { before4bis1(d); operation(d, 'listProjects')['x-gb-stability'] = 'preview'; });
    assert.ok(early.includes('declaration: GET /v1/projects: preview while its unit 4-bis/1 is not built: an operation not built is planned, and not served'), early.join('\n'));
    assert.ok(early.includes('openapi-served.json: GET /v1/projects: listProjects is served before its unit 4-bis/1 is built'));
});

test('a proof of H3 required before H3 is red, the rule kept for that world: the job\'s state without what H3 brings named as H3\'s; and that world, clean', () => {
    assert.deepEqual(problemsOf(beforeH3), []);
    const problems = problemsOf((d) => { beforeH3(d); delete (operation(d, 'getJob')['x-gb-since'] as JsonObject).H3; });
    assert.deepEqual([...problems].sort(), [
        `openapi-served.json: GET ${JOB}: getJob declares x-gb-proof 'request' before H3 is built`,
        `openapi-served.json: GET ${JOB}: getJob requires GB-Request-Proof before H3 is built: a proof H3 builds is not required in the document served before it`,
    ]);
});

test('H3 built, what it brought is required on the document served: a bound route with no request proof is red, its rotation stays served, and its closure stays declared', () => {
    const unproven = problemsOf((d) => {
        const getJob = operation(d, 'getJob');
        getJob.parameters = (getJob.parameters as JsonObject[]).filter((p) => p.$ref !== '#/components/parameters/RequestProof');
    });
    for (const source of ['declaration', 'openapi-core.json', 'openapi-served.json']) {
        assert.ok(unproven.includes(`${source}: GET ${JOB}: bound credential on the core without GB-Request-Proof`), `${source}: ${unproven.join('\n')}`);
    }
    const planned = problemsOf((d) => { operation(d, 'rotateClientKey')['x-gb-stability'] = 'planned'; });
    assert.ok(planned.includes('declaration: POST /v1/sessions/current/rotations: planned, though its unit H3 is built: a built operation is served'), planned.join('\n'));
    const noClosure = problemsOf((d) => { delete (((d.components as JsonObject).schemas as JsonObject).SessionExchange as { properties: JsonObject }).properties.closeCompromise; });
    assert.ok(noClosure.some((line) => line.startsWith('openapi-served.json: POST /v1/sessions: the exchange does not declare the closure of a compromise')), noClosure.join('\n'));
    // A later unit's member in the exchange's answer stays out of the document served, and out of its body: the control, in
    // before4bis1's world (variants/helpers.ts), whose `use` a unit not built adds to the exchange.
    const before = structuredClone(HONEST) as Mutable;
    before4bis1(before);
    const served = JSON.parse(emissionsOf(before)['openapi-served.json']) as { components: { schemas: Record<string, { properties: JsonObject }> } };
    assert.ok(!('use' in served.components.schemas.SessionExchange.properties));
    assert.ok(!('use' in served.components.schemas.SessionCreated.properties));
    assert.ok('closeCompromise' in served.components.schemas.SessionExchange.properties);
});

test('an API key admitted before the keys are built is red, one dropped once they are is red, and a session\'s use declared before the administrator\'s session is built', () => {
    // The world before the keys, made on before4bis1's (variants/helpers.ts): the keys' unit not built, its credential route
    // planned, and the job's state naming the key as what that unit adds. Clean; and red with the key folded into the
    // operation before its unit.
    const before = (d: Mutable) => {
        before4bis1(d);
        d.built = d.built.filter((unit) => unit !== '4-bis/0b');
        operation(d, 'getCurrentCredential')['x-gb-stability'] = 'planned';
        (operation(d, 'getJob')['x-gb-since'] as JsonObject)['4-bis/0b'] = { security: ['apiKey'], errors: ['operation_not_permitted'] };
    };
    assert.deepEqual(problemsOf(before), []);
    const key = problemsOf((d) => { before(d); delete (operation(d, 'getJob')['x-gb-since'] as JsonObject)['4-bis/0b']; });
    assert.deepEqual(key, [`openapi-served.json: GET ${JOB}: getJob admits an API key before the keys are built`]);
    // The rule flipped, the keys built: the served document that hides the job's key is red.
    const dropped = problemsOf(() => {}, (served) => { (((served.paths as JsonObject)[JOB] as JsonObject).get as JsonObject).security = [{ session: [] }]; });
    assert.ok(dropped.includes(`openapi-served.json: GET ${JOB}: getJob drops the API key its declaration admits, now that the keys are built`), dropped.join('\n'));
    // A key a later unit adds to an operation served, through its x-gb-since: the projection leaves it out, and the
    // served document is right to. Clean, the key's rule and every other: in before4bis1's world, the job's state naming
    // what that unit adds.
    assert.deepEqual(problemsOf((d) => {
        before4bis1(d);
        const since = operation(d, 'getJob')['x-gb-since'] as JsonObject;
        since['4-bis/1'] = { ...(since['4-bis/1'] as JsonObject), security: ['apiKey'] };
    }), []);
    // before4bis1's world, clean; and red with the logout's use folded into the operation before its unit.
    assert.deepEqual(problemsOf(before4bis1), []);
    const use = problemsOf((d) => { before4bis1(d); delete (operation(d, 'deleteCurrentSession')['x-gb-since'] as JsonObject)['4-bis/1']; });
    assert.ok(use.some((line) => /DELETE \/v1\/sessions\/current: deleteCurrentSession declares x-gb-session-use before the administrator's session is built/.test(line)), use.join('\n'));
});

test('the served document\'s own rules: x-gb-since, which the projection consumes, x-gb-unit, the declaration\'s own, and a problem response no code of the operation answers, each red by hand', () => {
    const since = problemsOf(() => {}, (served) => { (((served.paths as JsonObject)[JOB] as JsonObject).get as JsonObject)['x-gb-since'] = { '4-bis/2': {} }; });
    assert.ok(since.includes(`openapi-served.json: GET ${JOB}: getJob carries x-gb-since in the served document, which a projection consumes`), since.join('\n'));
    const unit = problemsOf(() => {}, (served) => { (((served.paths as JsonObject)[JOB] as JsonObject).get as JsonObject)['x-gb-unit'] = 'today'; });
    assert.ok(unit.includes(`openapi-served.json: GET ${JOB}: x-gb-unit in a document: the unit is the declaration's own, which no caller of the API reads`), unit.join('\n'));
    const conflict = problemsOf(() => {}, (served) => {
        ((((served.paths as JsonObject)[JOB] as JsonObject).get as JsonObject).responses as JsonObject)['409'] = { $ref: '#/components/responses/Problem' };
    });
    assert.ok(conflict.includes(`openapi-served.json: GET ${JOB}: getJob answers a problem at 409, which none of its codes answers: the served document describes no status its route does not answer`), conflict.join('\n'));
    // The control: the projection keeps the 403, which operation_not_permitted answers since the keys are built and
    // data_session_required since the administrator's session is, the 429 of their limits, and the boundary's common response
    // at the default.
    const served = JSON.parse(emissionsOf(HONEST)['openapi-served.json']) as JsonObject;
    const responses = (((served.paths as JsonObject)[JOB] as JsonObject).get as JsonObject).responses as JsonObject;
    assert.deepEqual(Object.keys(responses).sort(), ['200', '400', '401', '403', '404', '429', '503', 'default']);
    assert.deepEqual(responses.default, { $ref: BOUNDARY_RESPONSE });
});

// @lesson -- the boundary answers 404, 405, 413, 415, 417, 408, 503 and 500 on any operation: one common response, described
// once and named by a $ref at every operation's default on the core's planes, the gate holding it on every source.
const BOUNDARY_RESPONSE = '#/components/responses/BoundaryProblem';
const EDGE_RESPONSE = '#/components/responses/EdgeProblem';
const BOUNDARY_LINE = "#/components/responses/BoundaryProblem: the boundary's common response";
const HOLDERS = ['declaration', 'openapi-core.json', 'openapi-internal.json', 'openapi-served.json'];
const commonResponse = (d: Mutable): JsonObject => ((d.components as JsonObject).responses as JsonObject).BoundaryProblem as JsonObject;
const responsesOf = (d: Mutable, id: string): JsonObject => operation(d, id).responses as JsonObject;
const linesWith = (problems: readonly string[], text: string): string[] => problems.filter((line) => line.includes(text));

test('the boundary\'s common response is declared once, a problem of the table, its codes the problem table\'s BOUNDARY_CODES; every operation of the core\'s planes answers it at its default, an edge operation the edge\'s own, its codes EDGE_CODES', () => {
    const declared = commonResponse(structuredClone(HONEST) as Mutable);
    assert.deepEqual(declared.content, { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } });
    assert.deepEqual(declared['x-gb-errors'], [...BOUNDARY_CODES]);
    assert.ok((declared['x-gb-errors'] as string[]).includes('expectation_failed'), 'the boundary\'s 417 among them');
    const planes = new Map<string, number>();
    for (const o of (HONEST.operations as JsonObject[])) {
        const plane = String(o['x-gb-plane']);
        const responses = o.responses as JsonObject;
        if (plane === 'edge') assert.deepEqual(responses.default, { $ref: EDGE_RESPONSE }, String(o.operationId));
        else assert.deepEqual(responses.default, { $ref: BOUNDARY_RESPONSE }, String(o.operationId));
        planes.set(plane, (planes.get(plane) ?? 0) + 1);
    }
    // The core's own and one an opened tool (packages/masker-wire/src/tools.ts).
    assert.deepEqual(Object.fromEntries(planes), { core: 73 + OPENED_TOOL_NAMES.length, internal: 8, edge: 7 });
    // in each document that holds an operation of the core's planes, as it is emitted, and in none other
    const emitted = emissionsOf(HONEST);
    for (const name of ['openapi-core.json', 'openapi-internal.json', 'openapi-served.json', 'openapi-edge.json']) {
        const doc = JSON.parse(emitted[name]) as JsonObject;
        const common = ((doc.components as JsonObject).responses as JsonObject).BoundaryProblem;
        if (name === 'openapi-edge.json') assert.equal(common, undefined, name);
        else assert.deepEqual(common, declared, name);
    }
    // The edge's, in the edge's two documents alone, its codes the table's EDGE_CODES, the core's common response in neither.
    for (const name of ['openapi-edge.json', 'openapi-edge-served.json']) {
        const responses = (JSON.parse(emitted[name]).components as JsonObject).responses as JsonObject;
        assert.deepEqual((responses.EdgeProblem as JsonObject)['x-gb-errors'], [...EDGE_CODES], name);
        assert.equal(responses.BoundaryProblem, undefined, name);
    }
    for (const name of ['openapi-core.json', 'openapi-internal.json', 'openapi-served.json']) {
        assert.equal(((JSON.parse(emitted[name]).components as JsonObject).responses as JsonObject).EdgeProblem, undefined, name);
    }
    assert.deepEqual(checkSurface({ declaration: HONEST, committed: emitted, outcomes: WORKER_OUTCOMES }), []);
});

test('the boundary\'s common response taken out, or not a problem of the table, is red on the declaration and on every document that holds it', () => {
    const takenOut = problemsOf((d) => { delete ((d.components as JsonObject).responses as JsonObject).BoundaryProblem; });
    const absent = `${BOUNDARY_LINE} is not there: what the core's boundary answers on any of its operations is described once, there, and each operation of the core and internal planes answers it at its default`;
    assert.deepEqual(linesWith(takenOut, BOUNDARY_LINE), HOLDERS.map((source) => `${source}: ${absent}`));
    // what else it prints: each $ref left without its target, the rules' own (rules.ts, walkRefs)
    assert.equal(linesWith(takenOut, `/responses/default: $ref ${BOUNDARY_RESPONSE} does not resolve`).length, 81 + 73 + 8 + 73 + 3 * OPENED_TOOL_NAMES.length, takenOut.join('\n'));
    assert.ok(!takenOut.some((line) => line.startsWith('G0: ')), 'emitted again, G0 holds');
    const json = problemsOf((d) => { commonResponse(d).content = { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } }; });
    assert.deepEqual(linesWith(json, BOUNDARY_LINE), HOLDERS.map((source) => `${source}: ${BOUNDARY_LINE} answers {'application/json': {'schema': {'$ref': '#/components/schemas/Problem'}}}, not application/problem+json of #/components/schemas/Problem: every refusal of the boundary is a problem of the table`));
    const another = problemsOf((d) => { commonResponse(d).content = { 'application/problem+json': { schema: { type: 'object' } } }; });
    assert.equal(linesWith(another, `${BOUNDARY_LINE} answers {'application/problem+json': {'schema': {'type': 'object'}}}, not application/problem+json of #/components/schemas/Problem`).length, 4, another.join('\n'));
    // the control, in the same run: the honest declaration prints none of them
    assert.deepEqual(linesWith(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes: WORKER_OUTCOMES }), BOUNDARY_LINE), []);
});

test('the boundary\'s common response declares its request\'s id, as every answer, and two headers of its own, Allow and Retry-After, each of its type: either taken out, or of another type, is red on the declaration and on every document that holds it', () => {
    const declared = commonResponse(structuredClone(HONEST) as Mutable).headers as JsonObject;
    assert.deepEqual(Object.keys(declared), ['GB-Request-Id', 'Allow', 'Retry-After']);
    const headerLine = (name: string, type: string) => `${BOUNDARY_LINE} declares no header ${name} of type ${type}: a client reads it of a refusal of the boundary's, Allow with a 405 and Retry-After with a 503`;
    const withoutAllow = problemsOf((d) => { delete (commonResponse(d).headers as JsonObject).Allow; });
    assert.deepEqual(linesWith(withoutAllow, 'declares no header'), HOLDERS.map((source) => `${source}: ${headerLine('Allow', 'string')}`));
    const withoutRetry = problemsOf((d) => { delete commonResponse(d).headers; });
    assert.deepEqual(linesWith(withoutRetry, 'declares no header'), HOLDERS.flatMap((source) => [`${source}: ${headerLine('Allow', 'string')}`, `${source}: ${headerLine('Retry-After', 'integer')}`]));
    const asText = problemsOf((d) => { ((commonResponse(d).headers as JsonObject)['Retry-After'] as JsonObject).schema = { type: 'string' }; });
    assert.deepEqual(linesWith(asText, 'declares no header'), HOLDERS.map((source) => `${source}: ${headerLine('Retry-After', 'integer')}`));
    // the control, in the same run: the honest declaration prints none of them
    assert.deepEqual(linesWith(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes: WORKER_OUTCOMES }), 'declares no header'), []);
});

test('the boundary\'s common response\'s codes are BOUNDARY_CODES, in their order: one missing, one extra, a code off the wire, each red; the gate reports a malformed one and never throws', () => {
    const codes = (d: Mutable): string[] => commonResponse(d)['x-gb-errors'] as string[];
    const listLine = (problems: readonly string[]): string[] => linesWith(problems, "is not the problem table's BOUNDARY_CODES, in their order");
    const without417 = problemsOf((d) => { commonResponse(d)['x-gb-errors'] = codes(d).filter((code) => code !== 'expectation_failed'); });
    assert.deepEqual(listLine(without417).map((line) => line.slice(line.indexOf('missing'))), HOLDERS.map(() => "missing ['expectation_failed'], extra []; the list is the table's, never typed again"));
    const extra = problemsOf((d) => { codes(d).push('unauthorized'); });
    assert.deepEqual(listLine(extra).map((line) => line.slice(line.indexOf('missing'))), HOLDERS.map(() => "missing [], extra ['unauthorized']; the list is the table's, never typed again"));
    assert.deepEqual(linesWith(extra, 'does not travel on the wire'), [], 'unauthorized travels: it is an operation\'s code, not the boundary\'s');
    for (const [code, why] of [['malformed_parameter', 'an issue of invalid_request'], ['no_such_code', 'no code of the table']] as const) {
        const offTheWire = problemsOf((d) => { codes(d).push(code); });
        assert.deepEqual(linesWith(offTheWire, 'does not travel on the wire'), HOLDERS.map((source) => `${source}: ${BOUNDARY_LINE} names ${code}, which does not travel on the wire in the problem table`), why);
        assert.equal(listLine(offTheWire).length, 4, why);
    }
    const reordered = problemsOf((d) => { codes(d).reverse(); });
    assert.deepEqual(listLine(reordered).map((line) => line.slice(line.indexOf('missing'))), HOLDERS.map(() => "missing [], extra []; the list is the table's, never typed again"));
    const twice = problemsOf((d) => { codes(d).push('internal'); });
    assert.deepEqual(listLine(twice).map((line) => line.slice(line.indexOf('missing'))), HOLDERS.map(() => "missing [], extra ['internal']; the list is the table's, never typed again"));
    // malformed: reported, never a crash
    for (const malformed of [undefined, 'not_found', { not_found: true }, [null, 404]] as const) {
        const lines = problemsOf((d) => {
            if (malformed === undefined) delete commonResponse(d)['x-gb-errors'];
            else commonResponse(d)['x-gb-errors'] = malformed as unknown as JsonObject;
        });
        assert.equal(listLine(lines).length, 4, `${JSON.stringify(malformed)}: ${lines.join('\n')}`);
    }
    const notAnObject = problemsOf((d) => { ((d.components as JsonObject).responses as JsonObject).BoundaryProblem = 'BoundaryProblem'; });
    assert.equal(linesWith(notAnObject, `${BOUNDARY_LINE} is not there`).length, 4, notAnObject.join('\n'));
    // the control: the honest list, made from the table's, prints none
    assert.deepEqual(listLine(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes: WORKER_OUTCOMES })), []);
});

test('an operation of the core\'s planes without the common response at its default, or with anything else there, is red on each source that holds it; an edge operation without the edge\'s, or with the core\'s, is red', () => {
    const noDefault = (id: string): string => `${id} has no default response: an operation of the core's planes answers the boundary's common response there, ${BOUNDARY_RESPONSE}, beside its own codes by status`;
    // the definition of done's mutation: one operation's default taken out -- served, so on three sources
    const job = problemsOf((d) => { delete responsesOf(d, 'getJob').default; });
    assert.deepEqual(job, ['declaration', 'openapi-core.json', 'openapi-served.json'].map((source) => `${source}: GET ${JOB}: ${noDefault('getJob')}`));
    // an internal operation's, on the declaration and the internal document; a planned one's, which is not served: the list
    // of the projects, in before4bis1's world (variants/helpers.ts)
    const internal = problemsOf((d) => { delete responsesOf(d, 'internalIngestMasked').default; });
    assert.deepEqual(internal, ['declaration', 'openapi-internal.json'].map((source) => `${source}: POST /v1/ingest: ${noDefault('internalIngestMasked')}`));
    const planned = problemsOf((d) => { before4bis1(d); delete responsesOf(d, 'listProjects').default; });
    assert.deepEqual(planned, ['declaration', 'openapi-core.json'].map((source) => `${source}: GET /v1/projects: ${noDefault('listProjects')}`));
    // anything else at the default: the problem response, an inline response, a $ref with more beside it
    const others: JsonObject[] = [{ $ref: '#/components/responses/Problem' }, { description: 'Any refusal.' }, { $ref: BOUNDARY_RESPONSE, description: 'And more.' }];
    for (const other of others) {
        const lines = problemsOf((d) => { responsesOf(d, 'createSession').default = other; });
        const message = `POST /v1/sessions: createSession answers ${pyRepr(other)} at default, not the boundary's common response ${BOUNDARY_RESPONSE} alone`;
        assert.deepEqual(linesWith(lines, 'at default, not the boundary'), ['declaration', 'openapi-core.json', 'openapi-served.json'].map((source) => `${source}: ${message}`), lines.join('\n'));
    }
    // an edge operation with another default than the edge's: the common response of the core's boundary, or any other; and with none,
    // which leaves its boundary's errors undeclared
    for (const other of [{ $ref: BOUNDARY_RESPONSE }, { $ref: '#/components/responses/Problem' }]) {
        const lines = problemsOf((d) => { responsesOf(d, 'edgeSearch').default = other; });
        const message = `POST /v1/projects/{projectId}/search: edgeSearch, an edge operation, answers ${pyRepr(other)} at default, not the edge's common response ${EDGE_RESPONSE} alone: the edge is the masker's boundary, not the core's`;
        assert.deepEqual(linesWith(lines, 'an edge operation, answers'), ['declaration', 'openapi-edge.json', 'openapi-edge-served.json'].map((source) => `${source}: ${message}`));
    }
    const noEdgeDefault = problemsOf((d) => { delete responsesOf(d, 'edgeSearch').default; });
    assert.deepEqual(noEdgeDefault, ['declaration', 'openapi-edge.json', 'openapi-edge-served.json'].map((source) => `${source}: POST /v1/projects/{projectId}/search: edgeSearch has no default response: an operation of the edge's plane answers the edge's common response there, ${EDGE_RESPONSE}, beside its own codes by status`));
    // and by hand on the served document alone: G0, and the served document's own line
    const edited = problemsOf(() => {}, (served) => { delete ((((served.paths as JsonObject)[JOB] as JsonObject).get as JsonObject).responses as JsonObject).default; });
    assert.ok(edited.includes(`openapi-served.json: GET ${JOB}: ${noDefault('getJob')}`), edited.join('\n'));
    assert.ok(edited.some((line) => line.startsWith('G0: openapi-served.json is not the emission')));
    // the control, in the same run: every operation of the honest declaration answers it, and none of the lines is printed
    assert.deepEqual(linesWith(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes: WORKER_OUTCOMES }), 'default'), []);
});

test('the problem response at every operation\'s default: the served document\'s rule stays as it is for a numeric status and prints its lines, one an operation served in public; the common response it accepts', () => {
    const naive = problemsOf((d) => {
        for (const o of d.operations) if (o['x-gb-plane'] !== 'edge') (o.responses as JsonObject).default = { $ref: '#/components/responses/Problem' };
    });
    const served = linesWith(naive, 'answers a problem at default, which none of its codes answers');
    assert.deepEqual(served.map((line) => line.slice(0, line.indexOf(' answers'))).sort(), [
        'openapi-served.json: DELETE /v1/projects/{projectId}/apps/{appId}: deleteApp', 'openapi-served.json: DELETE /v1/projects/{projectId}/keys/{keyId}: revokeKey',
        'openapi-served.json: DELETE /v1/projects/{projectId}/closing-grants/{grantId}: deleteClosingGrant',
        'openapi-served.json: GET /v1/projects/{projectId}/closing-grants: listClosingGrants', 'openapi-served.json: POST /v1/projects/{projectId}/closing-grants: createClosingGrant',
        'openapi-served.json: DELETE /v1/projects/{projectId}/end-users/{endUserId}: deleteEndUser',
        'openapi-served.json: DELETE /v1/projects/{projectId}/spaces/{spaceId}/documents/{documentId}: deleteDocument',
        'openapi-served.json: DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}: deleteConversation',
        'openapi-served.json: DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}: deleteMessage',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget: forgetFacts',
        'openapi-served.json: DELETE /v1/projects/{projectId}/spaces/{spaceId}: deleteSpace', 'openapi-served.json: DELETE /v1/projects/{projectId}: deleteProject',
        'openapi-served.json: DELETE /v1/sessions/current: deleteCurrentSession',
        'openapi-served.json: GET /.well-known/oauth-authorization-server: getAuthorizationServerMetadata', 'openapi-served.json: GET /oauth/authorize: oauthAuthorize',
        'openapi-served.json: GET /oauth/callback: oauthCallback', 'openapi-served.json: GET /v1/credentials/current: getCurrentCredential',
        'openapi-served.json: GET /v1/masker/certificates: getMaskerCertificates', 'openapi-served.json: GET /v1/openapi.json: getSurface',
        'openapi-served.json: GET /v1/projects/{projectId}/administrators: listAdministrators',
        'openapi-served.json: GET /v1/projects/{projectId}/apps/{appId}: getApp', 'openapi-served.json: GET /v1/projects/{projectId}/apps: listApps',
        'openapi-served.json: GET /v1/projects/{projectId}/erasures: listErasures',
        'openapi-served.json: GET /v1/projects/{projectId}/erasures/{erasureId}: getErasure',
        'openapi-served.json: GET /v1/projects/{projectId}/erasures/{erasureId}/recipients: getErasureRecipients',
        `openapi-served.json: GET ${JOB}: getJob`, 'openapi-served.json: GET /v1/projects/{projectId}/keys/{keyId}: getKey',
        'openapi-served.json: GET /v1/projects/{projectId}/keys: listKeys', 'openapi-served.json: GET /v1/projects/{projectId}/spaces/{spaceId}/members: listMembers',
        'openapi-served.json: GET /v1/projects/{projectId}/spaces: listSpaces', 'openapi-served.json: GET /v1/projects: listProjects',
        'openapi-served.json: GET /v1/projects/{projectId}/types: listTypes', 'openapi-served.json: POST /v1/projects/{projectId}/types: declareType',
        'openapi-served.json: POST /v1/projects/{projectId}/types/{typeId}/state: closeType',
        'openapi-served.json: PATCH /v1/projects/{projectId}/apps/{appId}: updateApp', 'openapi-served.json: PATCH /v1/projects/{projectId}: updateProject',
        'openapi-served.json: POST /oauth/consent: oauthConsent',
        'openapi-served.json: POST /oauth/token: oauthToken', 'openapi-served.json: POST /v1/edge-tokens: createEdgeToken',
        'openapi-served.json: POST /v1/projects/{projectId}/administrator-removals: removeAdministrator',
        'openapi-served.json: POST /v1/projects/{projectId}/administrators: addAdministrator',
        'openapi-served.json: POST /v1/projects/{projectId}/apps: createApp',
        'openapi-served.json: POST /v1/projects/{projectId}/changes: readChanges',
        'openapi-served.json: POST /v1/projects/{projectId}/end-users: createEndUser', 'openapi-served.json: POST /v1/projects/{projectId}/erasure-requests: askErasure',
        'openapi-served.json: POST /v1/projects/{projectId}/veto-requests: askVeto', 'openapi-served.json: POST /v1/projects/{projectId}/person-request-closures: closePersonRequest',
        'openapi-served.json: GET /v1/projects/{projectId}/person-requests/{requestId}: getPersonRequest', 'openapi-served.json: GET /v1/projects/{projectId}/person-requests: listPersonRequests',
        'openapi-served.json: GET /v1/projects/{projectId}/policy: getPolicy', 'openapi-served.json: PUT /v1/projects/{projectId}/policy: putPolicy',
        'openapi-served.json: POST /v1/projects/{projectId}/erasure-proposals: proposeErasure', 'openapi-served.json: POST /v1/projects/{projectId}/erasures: confirmErasure',
        'openapi-served.json: POST /v1/projects/{projectId}/identity-links: linkIdentities',
        'openapi-served.json: POST /v1/projects/{projectId}/identity-lists: listIdentities',
        'openapi-served.json: POST /v1/projects/{projectId}/identity-unmerge-removals: removeUnmerge', 'openapi-served.json: POST /v1/projects/{projectId}/identity-unmerges: unmergeIdentities',
        'openapi-served.json: POST /v1/projects/{projectId}/identity-vetoes: vetoIdentities',
        'openapi-served.json: POST /v1/projects/{projectId}/key-revocations: revokeKeysHeldBy', 'openapi-served.json: POST /v1/projects/{projectId}/keys/{keyId}/adoptions: adoptKey',
        'openapi-served.json: POST /v1/projects/{projectId}/keys: createKey', 'openapi-served.json: POST /v1/projects/{projectId}/search: search', 'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/conversations: createConversation',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages: sendMessage',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history: readHistory',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked: readMaskedHistory',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/member-removals: removeMember',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/members: addMember',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces/{spaceId}/memories: ingestMemory',
        'openapi-served.json: POST /v1/projects/{projectId}/spaces: createSpace', 'openapi-served.json: POST /v1/projects: createProject',
        'openapi-served.json: POST /v1/sessions/current/rotations: rotateClientKey', 'openapi-served.json: POST /v1/sessions: createSession',
        ...OPENED_TOOL_NAMES.map((name) => `openapi-served.json: POST /v1/projects/{projectId}/tools/${name.replaceAll('_', '-')}: ${toolOperationId(name)}`),
    ].sort());
    // and the rule, on every holder: 81 operations in the declaration, 73 in the core's document, 8 internal, 73 served, and an opened tool's in three
    assert.equal(linesWith(naive, `at default, not the boundary's common response ${BOUNDARY_RESPONSE} alone`).length, 81 + 73 + 8 + 73 + 3 * OPENED_TOOL_NAMES.length);
    // the control: the common response at the same defaults, the honest declaration, prints neither
    assert.deepEqual(linesWith(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes: WORKER_OUTCOMES }), 'at default'), []);
});

test('the units\' permission is the served document\'s alone: claiming a unit built makes its elements required, and a unit outside the surface is refused', () => {
    // The claim in before4bis1's world (variants/helpers.ts), whose served document is the one the emitter's refusal leaves
    // committed: that world's, which holds none of the claimed unit's elements.
    const world = structuredClone(HONEST) as Mutable;
    before4bis1(world);
    const claim = structuredClone(world);
    claim.built = [...claim.built, '4-bis/1'];
    const claimed = checkSurface({ declaration: claim, committed: emissionsOf(claim, world), outcomes: WORKER_OUTCOMES });
    assert.ok(claimed.includes('G0: the emitter fails on openapi-served.json: ProjectionRefused: createSession names 4-bis/1 in x-gb-since, a unit built: fold it into the operation'), claimed.join('\n'));
    assert.ok(claimed.includes('declaration: GET /v1/projects: planned, though its unit 4-bis/1 is built: a built operation is served'));
    // its elements required of that served document, which holds none of them: the job's state's session use among them
    assert.ok(claimed.includes(`openapi-served.json: GET ${JOB}: getJob takes a session without x-gb-session-use in ['admin', 'any', 'data']: every operation that takes a session declares its use`));
    const unknown = problemsOf((d) => { d.built = [...d.built, '4-bis/9']; });
    assert.ok(unknown.some((line) => line.startsWith("declaration: built: the units built ['today', '4-bis/0', '4-bis/0b', 'H3', '4-bis/1', '4-bis/2', '4-bis/4', 'H6', 'IR-2', 'IR-3', 'IR-4', 'people', 'mcp', 'classes', 'erasure', 'end-user', 'policy', 'deletions', 'closing', 'feed', 'types', '4-bis/9'] are not units of the surface")), unknown.join('\n'));
    // And the core's full document is held to every unit: the job's state without its proof there is red, on beforeH3's
    // world too, whose served document holds no proof.
    const unproven = problemsOf((d) => {
        beforeH3(d);
        const getJob = operation(d, 'getJob');
        getJob.parameters = (getJob.parameters as JsonObject[]).filter((p) => p.$ref !== '#/components/parameters/RequestProof');
    });
    assert.ok(unproven.includes(`openapi-core.json: GET ${JOB}: bound credential on the core without GB-Request-Proof`), unproven.join('\n'));
    assert.ok(!unproven.some((line) => line.startsWith(`openapi-served.json: GET ${JOB}: bound credential`)), 'the rule is not in force on the document served before H3');
});

/** What says no next step: none, an empty text, white space alone -- ASCII's, and Unicode's with a line's end --, and no text at all. */
const SILENT: ReadonlyArray<readonly [string, unknown]> = [['none', undefined], ['empty', ''], ['blank', '   '], ['Unicode blank', '\u3000\n'], ['a number', 7]];

/** An entry of a table with its member as `said` gives it: taken out where it is none. */
function withMember<T extends object>(entry: T, member: string, said: unknown): T {
    const { [member]: _, ...rest } = entry as Record<string, unknown>;
    return (said === undefined ? rest : { ...rest, [member]: said }) as T;
}

// @lesson -- red with a refusal's code that said no next step, which no gate read (tools/surface/gate.ts, checkRefusalSteps): the problem
// table's codes and the clients' own, as the doors print them, held by nothing but their type; and with a step of white space alone, which
// every reading of the gate took for one, and an SDK's cause's or MCP's protocol's, which it did not read.
test('@lesson every refusal says its next step, in each table the gate reads -- a code\'s of the problem table and of the clients\' own, an SDK\'s cause\'s, an opened tool\'s, a refusal of MCP\'s protocol\'s beside its message --: none, empty, blank or no text, red in each; a client\'s own code on the wire red; the honest tables, given, green', () => {
    const committed = emissionsOf(HONEST);
    const honest: Refusals = { problems: PROBLEMS, clientProblems: CLIENT_PROBLEMS, causes: CLIENT_STEPS, mcp: MCP_REFUSALS, tools: TOOL_REFUSALS };
    assert.deepEqual(REFUSALS, honest, 'the tables the gate reads unless given: the surface\'s five');
    const gate = (refusals: Partial<Refusals>) => checkSurface({ declaration: HONEST, committed, outcomes: WORKER_OUTCOMES, refusals: { ...honest, ...refusals } });
    assert.deepEqual(gate({}), [], 'the control');
    for (const [what, said] of SILENT) {
        assert.deepEqual(gate({ problems: { ...PROBLEMS, not_found: withMember(PROBLEMS.not_found, 'nextStep', said) } }), ['declaration: problems: not_found says no next step'], what);
        assert.deepEqual(gate({ clientProblems: { ...CLIENT_PROBLEMS, usage: withMember(CLIENT_PROBLEMS.usage, 'nextStep', said) } }), ['declaration: clientProblems: usage says no next step'], what);
        assert.deepEqual(gate({ causes: { ...CLIENT_STEPS, no_operation: said } }), ['declaration: clientSteps: no_operation says no next step'], what);
        assert.deepEqual(gate({ tools: { ...TOOL_REFUSALS, type_not_found: said } }), ['declaration: toolRefusals: type_not_found says no next step'], what);
        assert.deepEqual(gate({ mcp: { ...MCP_REFUSALS, tool: withMember(MCP_REFUSALS.tool, 'nextStep', said) } }), ['declaration: mcpRefusals: tool says no next step'], what);
        assert.deepEqual(gate({ mcp: { ...MCP_REFUSALS, tool: withMember(MCP_REFUSALS.tool, 'message', said) } }), ['declaration: mcpRefusals: tool says no message'], what);
    }
    assert.deepEqual(gate({ clientProblems: { ...CLIENT_PROBLEMS, not_found: { nextStep: 'TEST.' } } }), ['declaration: clientProblems: not_found is a client\'s own and travels on the wire']);
});

// @lesson -- red with an operation's or a local command's step of white space alone (tools/surface/rules.ts; views.ts): the gate refused
// none and an empty one, and took a blank one for a step, its views made again from it.
test('@lesson every operation says its next step and its round trips, and every local command its line and its next step: none, empty or blank, red, the views made again from the declaration', () => {
    const route = 'GET /v1/openapi.json';
    const documents = ['declaration', 'openapi-core.json', 'openapi-served.json'];
    for (const [what, said] of SILENT.filter(([, value]) => value === undefined || typeof value === 'string')) {
        for (const member of ['x-gb-next-step', 'x-gb-round-trips']) {
            assert.deepEqual(problemsOf((d) => { Object.assign(d, { operations: [withMember(d.operations[0]!, member, said), ...d.operations.slice(1)] }); }),
                documents.map((source) => `${source}: ${route}: no ${member}`), `${member}, ${what}`);
        }
        for (const member of ['usage', 'nextStep']) {
            assert.deepEqual(problemsOf((d) => {
                const cli = d.cli as JsonObject;
                const [first, ...rest] = cli.localCommands as JsonObject[];
                cli.localCommands = [withMember(first!, member, said), ...rest];
            }), [`declaration: cli.localCommands: local command gb init says no ${member}`], `${member}, ${what}`);
        }
    }
});

// @lesson -- red with codes of the problem table no route answered (tools/surface/gate.ts, checkAnswered): no operation declared them and no
// common response named them, each a contract no caller could meet, and the gate read none of it.
test('@lesson every code of the problem table is answered by a route: a code no operation declares and no common response names is red, whether the table holds one more or an operation stops declaring its own; one a common response alone names green', () => {
    const committed = emissionsOf(HONEST);
    const gate = (problems: Refusals['problems']) => checkSurface({
        declaration: HONEST, committed, outcomes: WORKER_OUTCOMES, refusals: { problems, clientProblems: CLIENT_PROBLEMS, causes: CLIENT_STEPS, mcp: MCP_REFUSALS, tools: TOOL_REFUSALS },
    });
    const unanswered = (code: string) => `declaration: problems: ${code} is answered by no route: no operation declares it, no common response names it`;
    assert.deepEqual(gate(PROBLEMS), [], 'the control: the boundary\'s own codes, which its common response alone names, answered');
    assert.deepEqual(gate({ ...PROBLEMS, TEST_unanswered: PROBLEMS.not_a_member }), [unanswered('TEST_unanswered')]);
    // A code one operation alone declares, that operation declaring it no more.
    assert.deepEqual(problemsOf((d) => {
        const declare = operation(d, 'declareType');
        declare['x-gb-errors'] = (declare['x-gb-errors'] as string[]).filter((code) => code !== 'type_moved');
    }), [unanswered('type_moved')]);
});

test('a name of Object\'s prototype is a name like any other: the gate looks a name up as the declaration\'s own, as a Python dict does', () => {
    const schemas = (d: Mutable): JsonObject => (d.components as JsonObject).schemas as JsonObject;
    const has = (problems: readonly string[], text: string): void => assert.ok(problems.some((line) => line.includes(text)), `${text}\n${problems.join('\n')}`);
    has(problemsOf((d) => { const job = schemas(d).Job as JsonObject; job.required = [...(job.required as string[]), 'toString']; }), 'required toString is not among the properties');
    has(problemsOf((d) => { const getJob = operation(d, 'getJob'); getJob['x-gb-errors'] = [...(getJob['x-gb-errors'] as string[]), 'constructor']; }), 'error code constructor not in the problem table');
    // An operation named after the prototype: reported, `ROLE_TABLE[name]` a function of Object's where the table is read by its index.
    has(problemsOf((d) => { operation(d, 'listProjects').operationId = 'constructor'; }), 'constructor is not in the role table');
    has(problemsOf((d) => { const getJob = operation(d, 'getJob'); getJob['x-gb-fields'] = [...(getJob['x-gb-fields'] as string[]), 'valueOf']; }), 'x-gb-fields valueOf is not a property of');
    has(problemsOf((d) => { const getJob = operation(d, 'getJob'); getJob.security = [...(getJob.security as JsonObject[]), { hasOwnProperty: [] }]; }), 'security scheme hasOwnProperty is not declared');
    has(problemsOf((d) => { operation(d, 'getJob')['x-gb-mcp'] = 'toString'; }), 'MCP tool toString has no definition in mcp.tools');
    // And an outcome the worker writes with a member of that name, against its closed schema.
    const succeeded = WORKER_OUTCOMES.branches.find((b) => b.state === 'succeeded');
    assert.ok(succeeded !== undefined && isObject(succeeded.outcome));
    const outcomes = { ...WORKER_OUTCOMES, branches: [...WORKER_OUTCOMES.branches, { ...succeeded, id: 'prototype-member', outcome: { ...succeeded.outcome, constructor: 1 } }] };
    has(checkSurface({ declaration: HONEST, committed: emissionsOf(HONEST), outcomes }), `worker branch prototype-member (${succeeded.site}) does not validate against the succeeded outcome: $: property constructor is not allowed`);
});

test('the emissions\' folder holds the seven alone, as bytes: G0 refuses another file there, which ./tools/emit-surface removes, and an emission that is not UTF-8, where the emitter writes U+FFFD too', () => {
    const repo = mkdtempSync(join(tmpdir(), 'gb-surface-folder-'));
    try {
        const folder = join(repo, EMISSIONS_DIRECTORY);
        assert.deepEqual(writeEmissions(repo).removed, []);
        assert.deepEqual(checkTree(repo), [], 'the seven, as ./tools/emit-surface writes them');
        // A file the emitter does not write: an eighth document, written by hand.
        writeFileSync(join(folder, 'openapi-public.json'), readFileSync(join(folder, 'openapi-internal.json')));
        assert.deepEqual(checkTree(repo), [`G0: openapi-public.json is in ${EMISSIONS_DIRECTORY} and is no emission of the declaration: ./tools/emit-surface removes it`]);
        assert.deepEqual(writeEmissions(repo).removed, [`${EMISSIONS_DIRECTORY}/openapi-public.json`]);
        assert.deepEqual(readdirSync(folder).sort(), [...EMISSIONS].sort());
        assert.deepEqual(checkTree(repo), []);
        // A declaration that writes U+FFFD, and in its place on disk a byte that is no UTF-8: decoded loosely, it is U+FFFD
        // too, and the text the gate compares is the emitter's.
        const declaration = structuredClone(HONEST) as Mutable;
        const getSurface = operation(declaration, 'getSurface');
        getSurface.summary = `${String(getSurface.summary)} ${String.fromCharCode(0xfffd)}`;
        for (const [name, text] of Object.entries(emissionsOf(declaration))) writeFileSync(join(folder, name), text);
        assert.deepEqual(checkTree(repo, declaration), []);
        const core = readFileSync(join(folder, 'openapi-core.json'));
        const at = core.indexOf(Buffer.from([0xef, 0xbf, 0xbd]));
        assert.ok(at > 0, 'the emitter wrote U+FFFD');
        writeFileSync(join(folder, 'openapi-core.json'), Buffer.concat([core.subarray(0, at), Buffer.from([0xff]), core.subarray(at + 3)]));
        assert.deepEqual(checkTree(repo, declaration), [`G0: openapi-core.json is not UTF-8: an invalid sequence at byte ${at}`]);
        // And a byte order mark, which a decoder strips unless it is told to keep it: the bytes are not the emitter's.
        writeFileSync(join(folder, 'openapi-core.json'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), core]));
        assert.ok(checkTree(repo, declaration).includes('G0: openapi-core.json is not the emission of the declaration (first difference at byte 0)'));
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});
