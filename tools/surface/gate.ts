// THE SURFACE'S GATE, ./tools/check-surface: the declaration (packages/surface) and what it emits, held to the contract -- semantic, not only an
// equality, since a wrong declaration emits a wrong document equal to it. G0: each committed emission, byte for byte, the emitter's output.
// The rules (rules.ts) on the declaration and every document; the views (views.ts), the planes' documents and the CLI's and MCP's; the served
// documents, the declaration projected on the units built, held to the rules in force for them and to their own (no planned operation, no
// proof of a unit not built, no problem response at a status none of its codes answers); the boundary's common response and the edge's,
// each described once and at every operation's default; every refusal saying its next step -- a code's of the table or the clients'
// own, an SDK's cause's, MCP's protocol's --; and each code of the table answered by a route. Its negative controls: the variants
// (tools/surface/variants/) and tools/surface/gate.test.ts; the CLI's view has a probe of its own, sharing
// nothing (tools/surface/cliProbe.ts).

import { Buffer } from 'node:buffer';
import { canonical, emissionBuilders, EMISSIONS } from '../../packages/surface/src/emission.ts';
import type { DeclarationDocument } from '../../packages/surface/src/describe.ts';
import { UNITS } from '../../packages/surface/src/model.ts';
import { BOUNDARY_CODES, CLIENT_PROBLEMS, CLIENT_STEPS, EDGE_CODES, MCP_REFUSALS, PROBLEMS, TOOL_REFUSALS } from '../../packages/surface/src/problems.ts';
import { projectDocument } from '../../packages/surface/src/served.ts';
import { has, isNone, isObject, jeq, own, pyRepr, pyStr, saysSomething, type Json, type JsonObject, type Report } from './jsonSchema.ts';
import { PLANE_DOCUMENTS, PLANE_HOSTS, PLANE_SCHEMES, PLANES, PROOF_HEADERS, ROLE_TABLE } from './roles.ts';
import { checkSource, findParam, schemeNames, Source, type WorkerOutcomes } from './rules.ts';
import { checkCli, checkDocument, checkMcp } from './views.ts';

export type { WorkerOutcomes } from './rules.ts';

export type GateInput = {
    /** The declaration's JSON form (packages/surface/src/describe.ts). */
    readonly declaration: DeclarationDocument;
    /** Each committed emission, by file name, its text as committed; a missing one is absent. */
    readonly committed: Readonly<Record<string, string>>;
    /** The worker's outcomes the job's schema is checked against (tools/surface/workerOutcomes.ts). */
    readonly outcomes: WorkerOutcomes;
    /** What a refusal says, each with its next step: the problem table's codes, the clients' own, the SDKs' causes and MCP's refusals, unless given. */
    readonly refusals?: Refusals;
};

/** An entry of a table, as the gate reads it: its next step, and whatever else it holds. */
type Stepped = { readonly nextStep?: unknown; readonly [member: string]: unknown };

/**
 * The tables of what a refusal says, as the gate reads them: the codes a refusal answers with (PROBLEMS, CLIENT_PROBLEMS), the causes an
 * SDK's own refusal names (CLIENT_STEPS, each its step), the refusals of the MCP protocol both servers make (MCP_REFUSALS) and the codes an
 * opened tool refuses a call with (TOOL_REFUSALS, each its step).
 */
export type Refusals = {
    readonly problems: Readonly<Record<string, Stepped>>;
    readonly clientProblems: Readonly<Record<string, Stepped>>;
    readonly causes: Readonly<Record<string, unknown>>;
    readonly mcp: Readonly<Record<string, Stepped>>;
    readonly tools: Readonly<Record<string, unknown>>;
};

/** The tables the gate reads what a refusal says from, where it is given none: the surface's. */
export const REFUSALS: Refusals = Object.freeze({ problems: PROBLEMS, clientProblems: CLIENT_PROBLEMS, causes: CLIENT_STEPS, mcp: MCP_REFUSALS, tools: TOOL_REFUSALS });

const DECLARATION = 'declaration';
const SERVED = 'openapi-served.json';
/** The edge's served document: the same projection, on the edge's plane, which the masker serves and reads its routes from. */
const EDGE_SERVED = 'openapi-edge-served.json';

function collector(): { problems: string[]; problem: Report } {
    const problems: string[] = [];
    const seen = new Set<string>();
    return {
        problems,
        problem: (source, where, message) => {
            const line = where ? `${source}: ${where}: ${message}` : `${source}: ${message}`;
            if (!seen.has(line)) {
                seen.add(line);
                problems.push(line);
            }
        },
    };
}

/** G0: each committed emission, byte for byte, the emitter's output for the declaration, each made on its own. */
function checkEquality(declaration: DeclarationDocument, committed: Readonly<Record<string, string>>, problem: Report): Record<string, Json> {
    const emitted: Record<string, Json> = {};
    // The emitter refusing the declaration, or one emission of it, is a failure of G0, not a crash of the gate.
    let builders: Record<string, () => Json> = {};
    try {
        builders = emissionBuilders(declaration);
    } catch (error) {
        problem('G0', '', `the emitter fails on the declaration: ${(error as Error).name}: ${(error as Error).message}`);
    }
    for (const [name, build] of Object.entries(builders)) {
        try {
            emitted[name] = build();
        } catch (error) {
            problem('G0', '', `the emitter fails on ${name}: ${(error as Error).name}: ${(error as Error).message}`);
        }
    }
    const parsed: Record<string, Json> = {};
    for (const name of EMISSIONS) {
        const text = committed[name];
        if (text === undefined) {
            problem('G0', '', `${name} is missing`);
            continue;
        }
        if (name in emitted) {
            const raw = Buffer.from(text, 'utf8');
            const want = Buffer.from(canonical(emitted[name]), 'utf8');
            if (!raw.equals(want)) {
                let at = 0;
                while (at < Math.min(raw.length, want.length) && raw[at] === want[at]) at++;
                problem('G0', '', `${name} is not the emission of the declaration (first difference at byte ${at})`);
            }
        }
        try {
            parsed[name] = JSON.parse(text) as Json;
        } catch (error) {
            problem(name, '', `does not load: ${(error as Error).message}`);
        }
    }
    return parsed;
}

/** The declaration's planes, its documents and its units built. */
function checkDeclarationLevel(decl: JsonObject, problem: Report): void {
    const planes = isObject(decl.planes) ? decl.planes : {};
    for (const plane of Object.keys(planes)) if (!PLANES.has(plane)) problem(DECLARATION, 'planes', `plane ${plane} not in ${pyRepr([...PLANES].sort())}`);
    for (const [plane, [host, isPublic]] of Object.entries(PLANE_HOSTS)) {
        const spec = planes[plane];
        if (!isObject(spec)) {
            problem(DECLARATION, 'planes', `no plane ${plane}`);
            continue;
        }
        const url = isObject(spec.server) ? spec.server.url : undefined;
        if (host !== null && url !== host) problem(DECLARATION, `planes.${plane}`, `server ${pyRepr(url)}, not ${host}: each public plane is served at a host of its own`);
        // An url absent or null is none (isNone), and none is a plane's host (the internal plane's), so that a plane without
        // its url is told so: undefined, compared as it is, would match no host and say nothing.
        if (host === null && Object.values(PLANE_HOSTS).some(([h]) => h === (isNone(url) ? null : url))) problem(DECLARATION, `planes.${plane}`, `server ${pyRepr(url)} is a public plane's`);
        if (spec.public !== isPublic) problem(DECLARATION, `planes.${plane}`, `public ${pyRepr(spec.public)}, not ${pyRepr(isPublic)}`);
        const schemes = new Set((Array.isArray(spec.securitySchemes) ? spec.securitySchemes : []).map(String));
        const want = PLANE_SCHEMES[plane];
        if (schemes.size !== want.size || ![...schemes].every((s) => want.has(s))) problem(DECLARATION, `planes.${plane}`, `securitySchemes ${pyRepr(spec.securitySchemes)}, not ${pyRepr([...want].sort())}`);
    }
    const documents = Object.values(planes).filter(isObject).map((spec) => String(spec.document));
    if (documents.length !== PLANE_DOCUMENTS.length || ![...documents].sort().every((d, i) => d === [...PLANE_DOCUMENTS].sort()[i])) {
        problem(DECLARATION, 'planes', `documents ${pyRepr(documents)} are not ${pyRepr(PLANE_DOCUMENTS)}`);
    }
    for (const op of (Array.isArray(decl.operations) ? decl.operations : []).filter(isObject)) {
        if (!has(planes, String(op['x-gb-plane']))) problem(DECLARATION, `${String(op.method).toUpperCase()} ${String(op.path)}`, `x-gb-plane ${pyRepr(op['x-gb-plane'])} is not a declared plane`);
    }
    const built = decl.built;
    if (!Array.isArray(built) || built.some((unit) => !(UNITS as readonly string[]).includes(String(unit)))) {
        problem(DECLARATION, 'built', `the units built ${pyRepr(built)} are not units of the surface ${pyRepr([...UNITS])}`);
    }
    // The problem table's actions are the problem's own: a code whose action the Problem schema does not admit answers a
    // body its own description refuses.
    const problemSchema = isObject(decl.components) && isObject((decl.components as JsonObject).schemas) ? ((decl.components as JsonObject).schemas as JsonObject).Problem : undefined;
    const actions = isObject(problemSchema) && isObject(problemSchema.properties) && isObject(problemSchema.properties.action) ? problemSchema.properties.action.enum : undefined;
    for (const [code, spec] of Object.entries(PROBLEMS)) {
        if (!Array.isArray(actions) || !actions.includes(spec.action)) problem(DECLARATION, '#/components/schemas/Problem', `the action ${spec.action} of ${code} is not among the problem's actions`);
    }
}

/**
 * The schemes a declared operation admits with the units built: the names of its security requirements, less every
 * requirement that names a scheme a unit not built adds (its x-gb-since's `security`), as the projection reads the
 * declaration (packages/surface/src/served.ts) -- read here on its own, the gate importing nothing of the projection.
 */
function schemesInForce(op: JsonObject, built: ReadonlySet<string>): Set<string> {
    const since = isObject(op['x-gb-since']) ? op['x-gb-since'] : {};
    const later = new Set<string>();
    for (const [unit, adds] of Object.entries(since)) {
        if (built.has(unit) || !isObject(adds)) continue;
        for (const name of Array.isArray(adds.security) ? adds.security : []) later.add(String(name));
    }
    const names = new Set<string>();
    for (const requirement of Array.isArray(op.security) ? op.security : []) {
        if (!isObject(requirement) || Object.keys(requirement).some((name) => later.has(name))) continue;
        for (const name of Object.keys(requirement)) names.add(name);
    }
    return names;
}

/** The served document's own rules, against the declaration it projects and the units built. */
function checkServed(src: Source, decl: JsonObject, built: ReadonlySet<string>, problem: Report): void {
    const declared = new Map((Array.isArray(decl.operations) ? decl.operations : []).filter(isObject).map((o) => [String(o.operationId), o]));
    for (const [method, path, o] of src.ops) {
        if (!isObject(o)) continue;
        const w = `${method.toUpperCase()} ${path}`;
        // the operationId as pyRepr prints one: an absent one None
        const oid = pyStr(o.operationId);
        const source = declared.get(String(o.operationId));
        if (source !== undefined && source['x-gb-stability'] === 'planned') problem(src.name, w, `${oid} is planned, and served: an operation is served once its unit is built`);
        if (o['x-gb-stability'] === 'planned') problem(src.name, w, `${oid} is served as planned`);
        // The unit is the declaration's: the document names none.
        const unit = source?.['x-gb-unit'];
        if (typeof unit === 'string' && !built.has(unit)) problem(src.name, w, `${oid} is served before its unit ${unit} is built`);
        if ('x-gb-since' in o) problem(src.name, w, `${oid} carries x-gb-since in the served document, which a projection consumes`);
        const answered = new Set((Array.isArray(o['x-gb-errors']) ? o['x-gb-errors'] : []).map(String)
            .filter((code) => Object.prototype.hasOwnProperty.call(PROBLEMS, code)).map((code) => String(PROBLEMS[code as keyof typeof PROBLEMS].status)));
        for (const [status, response] of Object.entries(isObject(o.responses) ? o.responses : {})) {
            if (isObject(response) && response.$ref === '#/components/responses/Problem' && !answered.has(status)) {
                problem(src.name, w, `${oid} answers a problem at ${status}, which none of its codes answers: the served document describes no status its route does not answer`);
            }
        }
        if (!built.has('H3')) {
            for (const name of PROOF_HEADERS) {
                const p = findParam(src, o, name, 'header');
                if (p !== null && p.required === true) problem(src.name, w, `${oid} requires ${name} before H3 is built: a proof H3 builds is not required in the document served before it`);
            }
            if (o['x-gb-proof'] === 'request' || o['x-gb-proof'] === 'envelope') problem(src.name, w, `${oid} declares x-gb-proof ${pyRepr(o['x-gb-proof'])} before H3 is built`);
            if (o['x-gb-sealed'] === true) problem(src.name, w, `${oid} is sealed before H3 is built`);
        }
        // The keys' rule, flipped once their unit is built: before, no served operation admits a key; after, the served
        // document holds the API key wherever the declaration admits one in force -- not where a unit not built adds it,
        // which the projection leaves out --, so that a projection that dropped it, a key a route serves and the document
        // hides, is red.
        if (!built.has('4-bis/0b')) {
            if (schemeNames(o).has('apiKey')) problem(src.name, w, `${oid} admits an API key before the keys are built`);
        } else if (source !== undefined && schemesInForce(source, built).has('apiKey') && !schemeNames(o).has('apiKey')) {
            problem(src.name, w, `${oid} drops the API key its declaration admits, now that the keys are built`);
        }
    }
}

/** The boundary's common response, where a source names it, and what it answers. */
const BOUNDARY_RESPONSE = '#/components/responses/BoundaryProblem';
/** The edge's common response, the masker's boundary's. */
const EDGE_RESPONSE = '#/components/responses/EdgeProblem';
const BOUNDARY_CONTENT: Json = { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } };
/**
 * The headers the boundary's common response declares, each with its schema's type: what a client reads of a refusal of
 * the boundary's -- Allow with a 405, Retry-After with a 503. The edge's declares the same two, its Retry-After with a 429
 * as well.
 */
const BOUNDARY_HEADERS: Readonly<Record<string, string>> = { Allow: 'string', 'Retry-After': 'integer' };

/** A common response of a boundary's: the planes whose operations answer it, where it is, its codes, and the words its lines say it in. */
type CommonResponse = {
    readonly planes: ReadonlySet<string>;
    readonly component: string;
    readonly ref: string;
    readonly codes: readonly string[];
    readonly codesName: string;
    /** "the boundary's common response", "the edge's common response". */
    readonly title: string;
    /** What it describes, in the line that says it is not there. */
    readonly absent: string;
    readonly operation: string;
    readonly headersRead: string;
};

const CORE_COMMON: CommonResponse = {
    planes: new Set(['core', 'internal']), component: 'BoundaryProblem', ref: BOUNDARY_RESPONSE, codes: BOUNDARY_CODES, codesName: 'BOUNDARY_CODES',
    title: "the boundary's common response",
    absent: "what the core's boundary answers on any of its operations is described once, there, and each operation of the core and internal planes answers it at its default",
    operation: "an operation of the core's planes", headersRead: 'Allow with a 405 and Retry-After with a 503',
};

const EDGE_COMMON: CommonResponse = {
    planes: new Set(['edge']), component: 'EdgeProblem', ref: EDGE_RESPONSE, codes: EDGE_CODES, codesName: 'EDGE_CODES',
    title: "the edge's common response",
    absent: "what the edge's boundary, the masker's, answers on any of its operations is described once, there, and each operation of the edge's plane answers it at its default",
    operation: "an operation of the edge's plane", headersRead: 'Allow with a 405 and Retry-After with a 429 or a 503',
};

/**
 * A boundary's common response, on one source: each operation of its planes answers it at its default and nothing else there, and
 * where the source holds an operation of its planes, the response is there, a problem of the table, its codes the table's list in
 * their order. The core's (BoundaryProblem, the core's and the internal plane's) and the edge's (EdgeProblem, the masker's).
 */
function checkCommon(src: Source, common: CommonResponse, problem: Report): void {
    let held = false;
    for (const [method, path, o] of src.ops) {
        if (!isObject(o) || !common.planes.has(String(o['x-gb-plane']))) continue;
        const w = `${method.toUpperCase()} ${path}`;
        const oid = pyStr(o.operationId);
        const responses = isObject(o.responses) ? o.responses : {};
        held = true;
        if (!has(responses, 'default')) {
            problem(src.name, w, `${oid} has no default response: ${common.operation} answers ${common.title} there, ${common.ref}, beside its own codes by status`);
        } else if (!jeq(responses.default, { $ref: common.ref })) {
            const edge = common === EDGE_COMMON ? ": the edge is the masker's boundary, not the core's" : '';
            problem(src.name, w, `${oid}${common === EDGE_COMMON ? ', an edge operation,' : ''} answers ${pyRepr(responses.default)} at default, not ${common.title} ${common.ref} alone${edge}`);
        }
    }
    if (!held) return;
    const found = own(isObject(src.components.responses) ? src.components.responses : {}, common.component);
    if (!isObject(found)) {
        problem(src.name, common.ref, `${common.title} is not there: ${common.absent}`);
        return;
    }
    if (!jeq(found.content, BOUNDARY_CONTENT)) {
        problem(src.name, common.ref, `${common.title} answers ${pyRepr(found.content)}, not application/problem+json of #/components/schemas/Problem: every refusal of the boundary is a problem of the table`);
    }
    const headers = isObject(found.headers) ? found.headers : {};
    for (const [name, type] of Object.entries(BOUNDARY_HEADERS)) {
        const header = own(headers, name);
        const schema = isObject(header) && isObject(header.schema) ? header.schema : null;
        if (schema === null || schema.type !== type) {
            problem(src.name, common.ref, `${common.title} declares no header ${name} of type ${type}: a client reads it of a refusal of the boundary's, ${common.headersRead}`);
        }
    }
    const errors = found['x-gb-errors'];
    const listed = Array.isArray(errors) ? errors : [];
    for (const code of listed) {
        if (typeof code !== 'string' || !has(PROBLEMS, code)) problem(src.name, common.ref, `${common.title} names ${pyStr(code)}, which does not travel on the wire in the problem table`);
    }
    if (!jeq(errors, [...common.codes])) {
        const missing = common.codes.filter((code) => !listed.includes(code));
        const extra = listed.filter((code, at) => typeof code !== 'string' || !common.codes.includes(code) || listed.indexOf(code) !== at);
        problem(src.name, common.ref, `${common.title}'s x-gb-errors ${pyRepr(errors)} is not the problem table's ${common.codesName}, in their order: missing ${pyRepr(missing)}, extra ${pyRepr(extra)}; the list is the table's, never typed again`);
    }
}

/** The core's boundary's common response and the edge's, on one source. */
function checkBoundary(src: Source, problem: Report): void {
    checkCommon(src, CORE_COMMON, problem);
    checkCommon(src, EDGE_COMMON, problem);
}

/**
 * Every refusal says its next step, a text that says something (saysSomething): each code's of the problem table, on the wire, and of the
 * clients' own, which no wire carries -- so a code that travels on the wire is never a client's own too --, each SDK's cause's, each of a
 * tool's refusals', and each refusal of the MCP protocol's beside its message.
 */
function checkRefusalSteps(refusals: Refusals, problem: Report): void {
    for (const [where, table] of [['problems', refusals.problems], ['clientProblems', refusals.clientProblems], ['mcpRefusals', refusals.mcp]] as const) {
        for (const [code, spec] of Object.entries(table)) if (!saysSomething(spec.nextStep)) problem(DECLARATION, where, `${code} says no next step`);
    }
    for (const [where, steps] of [['clientSteps', refusals.causes], ['toolRefusals', refusals.tools]] as const) {
        for (const [cause, step] of Object.entries(steps)) if (!saysSomething(step)) problem(DECLARATION, where, `${cause} says no next step`);
    }
    for (const [name, refusal] of Object.entries(refusals.mcp)) if (!saysSomething(refusal.message)) problem(DECLARATION, 'mcpRefusals', `${name} says no message`);
    for (const code of Object.keys(refusals.clientProblems)) if (has(refusals.problems, code)) problem(DECLARATION, 'clientProblems', `${code} is a client's own and travels on the wire`);
}

/**
 * Every code of the problem table is answered by a route: an operation declares it, or a common response its plane's operations answer at
 * their default names it. A code no route answers is a contract no caller can meet: it leaves the table.
 */
function checkAnswered(decl: JsonObject, problems: Refusals['problems'], problem: Report): void {
    const responses = isObject(decl.components) && isObject(decl.components.responses) ? Object.values(decl.components.responses) : [];
    const answering = [...(Array.isArray(decl.operations) ? decl.operations : []), ...responses].filter(isObject);
    const answered = new Set(answering.flatMap((at) => (Array.isArray(at['x-gb-errors']) ? at['x-gb-errors'].map(String) : [])));
    for (const code of Object.keys(problems)) if (!answered.has(code)) problem(DECLARATION, 'problems', `${code} is answered by no route: no operation declares it, no common response names it`);
}

/** The problems of the surface, one a line: "<source>: <where>: <message>". None when the surface holds its contract. */
export function checkSurface(input: GateInput): readonly string[] {
    const { problems, problem } = collector();
    const decl = input.declaration as JsonObject;
    const parsed = checkEquality(input.declaration, input.committed, problem);
    checkDeclarationLevel(decl, problem);
    const refusals = input.refusals ?? REFUSALS;
    checkRefusalSteps(refusals, problem);
    checkAnswered(decl, refusals.problems, problem);
    const built = new Set((Array.isArray(decl.built) ? decl.built : []).map(String));
    const dsrc = new Source(DECLARATION, decl, 'declaration');
    checkSource(dsrc, input.outcomes, null, built, problem);
    checkBoundary(dsrc, problem);
    const declaredIds = new Set(dsrc.ops.map(([, , o]) => (isObject(o) ? String(o.operationId) : '')));
    for (const oid of Object.keys(ROLE_TABLE).sort()) if (!declaredIds.has(oid)) problem(DECLARATION, 'operations', `${oid} is in the role table and not declared`);
    const operations = (Array.isArray(decl.operations) ? decl.operations : []).filter(isObject);
    for (const [plane, spec] of Object.entries(isObject(decl.planes) ? decl.planes : {})) {
        const name = isObject(spec) ? String(spec.document) : '';
        const doc = parsed[name];
        if (isObject(doc)) {
            const src = new Source(name, doc, 'openapi');
            checkSource(src, input.outcomes, null, null, problem);
            checkDocument(src, decl, plane, operations, problem);
            checkBoundary(src, problem);
        }
    }
    for (const [name, plane] of [[SERVED, 'core'], [EDGE_SERVED, 'edge']] as const) {
        const served = parsed[name];
        if (!isObject(served)) continue;
        let projected: JsonObject | null = null;
        try {
            projected = projectDocument(input.declaration) as JsonObject;
        } catch (error) {
            problem(name, '', `the declaration does not project on its units built: ${(error as Error).message}`);
        }
        const src = new Source(name, served, 'openapi');
        checkSource(src, input.outcomes, built, null, problem);
        if (projected !== null) checkDocument(src, projected, plane, (Array.isArray(projected.operations) ? projected.operations : []).filter(isObject), problem);
        checkServed(src, decl, built, problem);
        checkBoundary(src, problem);
    }
    if (isObject(parsed['cli.json'])) checkCli(parsed['cli.json'], decl, parsed, problem);
    if (isObject(parsed['mcp.json'])) checkMcp(parsed['mcp.json'], decl, problem);
    return problems;
}
