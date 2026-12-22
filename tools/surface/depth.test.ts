// The walks of a schema at every depth: the gate's (tools/surface/rules.ts, jsonSchema.ts) and the CLI's probe's
// (tools/surface/cliProbe.ts), each on its own. A walk ends where the schema ends, or at a $ref it has followed; a
// validator that cannot read a schema whole refuses it, a problem of the gate's or a red of the probe's with its reason.
// A schema thousands of levels deep is built by a loop, never by a recursion only this runtime's deeper stack survives.
//
// @lesson -- red with a walk of either that ends at a bound as a success: a secret marked below it (at the 65th level of
// Credential.extra, in the true zod source) is then green in that check while its canary reaches the declared stdout of
// gb auth status; the probe shares no code with the gate, and a bound they shared would be a blind spot they share. Each
// of their visits -- a property, a required name, a single value, an alternative, a reason, an open object, a $ref's
// target, a name of the stdout, a validation -- is held here deep, beside a shallow control.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { canonical, describe, emit, EMISSIONS, SURFACE, type DeclarationDocument } from '../../packages/surface/src/index.ts';
import { emissionBuilders } from '../../packages/surface/src/emission.ts';
import { annotate, component as registered, z } from '../../packages/surface/src/zod.ts';
import { probeCliView, type ProbeDocuments } from './cliProbe.ts';
import { checkSurface } from './gate.ts';
import { deref, refCycle, resolverOf, TooDeep, validate, VALIDATE_DEPTH, type Json, type JsonObject } from './jsonSchema.ts';
import { branches, secretWalk, topProperties, topRequired } from './rules.ts';
import { WORKER_OUTCOMES } from './workerOutcomes.ts';

/** The cases' bound: the gate is pure, and the slowest case here runs in a fraction of a second. */
const BOUND = { timeout: 120_000 };

type ZodObject = z.ZodObject<z.ZodRawShape>;
const SCHEMAS = SURFACE.components.schemas as unknown as Record<string, z.ZodType>;
const component = (name: string): ZodObject => SCHEMAS[name] as unknown as ZodObject;

/** The JSON form of the declaration with `change` made to the zod source, which it undoes in a finally, whatever happens. */
function fromZod(change: () => () => void): DeclarationDocument {
    const undo = change();
    try {
        return describe(SURFACE);
    } finally {
        undo();
    }
}

/** A change that sets `key` of a zod object's shape, and its undoing. */
const shapeKey = (schema: ZodObject, key: string, value: z.ZodType) => (): (() => void) => {
    const shape = schema.shape as Record<string, z.ZodType>;
    const had = Object.prototype.hasOwnProperty.call(shape, key);
    const before = shape[key];
    shape[key] = value;
    return () => {
        if (had) shape[key] = before;
        else delete shape[key];
    };
};

/** A change that sets the JSON schema of an operation's response, and its undoing. */
const responseSchema = (operationId: string, status: string, value: z.ZodType) => (): (() => void) => {
    const operation = (SURFACE.operations as unknown as JsonObject[]).find((o) => o.operationId === operationId) as unknown as { responses: Record<string, { content: Record<string, { schema: z.ZodType }> }> };
    const media = operation.responses[status].content['application/json'];
    const before = media.schema;
    media.schema = value;
    return () => {
        media.schema = before;
    };
};

/** A union `levels` deep, as zod writes a union of unions: anyOf [dead, anyOf [dead, ... anyOf [dead, leaf]]]. */
function nestedUnion(levels: number, leaf: z.ZodType, dead: () => z.ZodType): z.ZodType {
    let schema = leaf;
    for (let level = 0; level < levels; level++) schema = z.union([dead(), schema]);
    return schema;
}

/** What ./tools/emit-surface would commit for `declaration`; an emission its emitter refuses left as the honest one. */
function committedOf(declaration: DeclarationDocument): Record<string, string> {
    const builders = emissionBuilders(declaration);
    const honest = emit(describe(SURFACE));
    return Object.fromEntries(EMISSIONS.map((name) => {
        try {
            return [name, canonical(builders[name]())];
        } catch {
            return [name, canonical(honest[name])];
        }
    }));
}

const gateOf = (declaration: DeclarationDocument): readonly string[] => checkSurface({ declaration, committed: committedOf(declaration), outcomes: WORKER_OUTCOMES });

/** What the probe reads of `declaration`'s emissions: the CLI's view and the documents its outputs point into. */
function viewOf(declaration: DeclarationDocument): Record<string, JsonObject> {
    const docs = emit(declaration);
    return Object.fromEntries(['cli.json', 'openapi-core.json', 'openapi-edge.json', 'openapi-internal.json'].map((name) => [name, JSON.parse(canonical(docs[name as keyof typeof docs])) as JsonObject]));
}

/** The JSON form of the honest declaration, to change as the gate's variants change it. */
const honestJson = (): JsonObject => structuredClone(describe(SURFACE)) as JsonObject;
const schemasOf = (d: JsonObject): JsonObject => (d.components as JsonObject).schemas as JsonObject;
const parametersOf = (d: JsonObject): JsonObject => (d.components as JsonObject).parameters as JsonObject;
const operationOf = (d: JsonObject, id: string): JsonObject => (d.operations as JsonObject[]).find((o) => o.operationId === id) as JsonObject;

const has = (lines: readonly string[], line: string): void => assert.ok(lines.includes(line), `missing:\n${line}\namong:\n${lines.join('\n')}`);
const lacks = (lines: readonly string[], fragment: string): void => assert.ok(!lines.some((l) => l.includes(fragment)), `unexpected ${fragment} among:\n${lines.join('\n')}`);

// ------------------------------------------------------------------------ the secret 65 levels down Credential.extra

/** Credential.extra `levels` levels deep: nested strict objects, and a string marked x-gb-secret at the last level. */
function credentialExtra(levels: number): DeclarationDocument {
    let schema: z.ZodType = annotate(z.string(), { 'x-gb-secret': true });
    for (let level = 1; level < levels; level++) schema = z.strictObject({ inner: schema });
    return fromZod(shapeKey(component('Credential'), 'extra', schema.optional()));
}

/** The label the secret walks give Credential.extra's secret at `levels`: extra, then inner at each level below. */
const extraLabel = (levels: number): string => ['extra', ...Array.from({ length: levels - 1 }, () => 'inner')].join('.');

const CREDENTIAL = 'GET /v1/credentials/current';
const NESTED = "the only admitted form is a top-level string property of a secret operation's response, marked on itself, which its CLI "
    + 'projection omits by name; a secret in a container or below a property it cannot represent';
const SECRET_OPS = "['adoptKey', 'createEdgeToken', 'createKey', 'createSession', 'oauthToken']";

/** The gate's lines on the secret at `levels`: nested, on an operation that is no secret one, on the CLI's output. */
function gateLinesOnExtra(levels: number): string[] {
    const label = extraLabel(levels);
    return [
        `declaration: ${CREDENTIAL}: a secret nested at ['${label}']: ${NESTED}`,
        `declaration: ${CREDENTIAL}: getCurrentCredential answers a secret ['${label}'], and is not one of the secret operations ${SECRET_OPS}`,
        `openapi-core.json: ${CREDENTIAL}: a secret nested at ['${label}']: ${NESTED}`,
        `openapi-core.json: ${CREDENTIAL}: getCurrentCredential answers a secret ['${label}'], and is not one of the secret operations ${SECRET_OPS}`,
        // Served, its unit built: the document the core serves holds the secret as well.
        `openapi-served.json: ${CREDENTIAL}: a secret nested at ['${label}']: ${NESTED}`,
        `openapi-served.json: ${CREDENTIAL}: getCurrentCredential answers a secret ['${label}'], and is not one of the secret operations ${SECRET_OPS}`,
        `cli.json: gb auth status: output 200 is the HTTP response, which carries the secret(s) ['${label}']`,
    ];
}

test('from the true zod source: a secret marked at level 65 of Credential.extra makes the gate red', BOUND, () => {
    const declaration = credentialExtra(65);
    // the case is what it says: the source holds the secret at level 65, where the walk finds it
    const extra = ((schemasOf(declaration as JsonObject).Credential as JsonObject).properties as JsonObject).extra;
    assert.ok(secretWalk(extra, resolverOf(declaration as Json))[0].some(([label]) => label === extraLabel(65).slice('extra.'.length)));
    assert.deepEqual([...gateOf(declaration)].sort(), gateLinesOnExtra(65).sort());
});

test('from the true zod source: the CLI\'s probe alone is red on the secret at level 65, at gb auth status', BOUND, () => {
    const result = probeCliView(viewOf(credentialExtra(65)));
    assert.equal(result.ok, false, result.lines.join('\n'));
    assert.deepEqual(result.red, ['gb auth status 200']);
    const status = result.outputs.find((o) => o.command === 'gb auth status');
    assert.ok(status !== undefined, 'gb auth status is an output with a secret');
    assert.deepEqual(status.sites, [{ label: extraLabel(65), kind: 'marker', admitted: false }]);
    assert.ok(status.problems.includes(`secret(s) the projection cannot represent: ['${extraLabel(65)}']`), status.problems.join('\n'));
    // A limit kept, and loud (cliProbe.ts, generate): the synthetic payload stops at 32 levels, so the canary of a site
    // below them is not in the plaintext, and the control says the probe cannot see that leak -- a red, never a pass.
    assert.ok(status.problems.includes('a canary is not in the serialization of the plaintext: the probe cannot see that leak'), status.problems.join('\n'));
});

test('the controls at levels 32, 64 and 66 are red in the gate and in the probe', BOUND, () => {
    for (const levels of [32, 64, 66]) {
        const declaration = credentialExtra(levels);
        assert.deepEqual([...gateOf(declaration)].sort(), gateLinesOnExtra(levels).sort(), `gate at ${levels}`);
        const result = probeCliView(viewOf(declaration));
        assert.equal(result.ok, false, `probe at ${levels}`);
        assert.deepEqual(result.red, ['gb auth status 200'], `probe at ${levels}`);
        assert.deepEqual(result.outputs.find((o) => o.command === 'gb auth status')?.sites.map((s) => s.label), [extraLabel(levels)], `probe at ${levels}`);
    }
});

test('the honest declaration is green in the gate and in the probe, beside the secret at level 65 red in the same run', BOUND, () => {
    const honest = describe(SURFACE);
    assert.deepEqual(gateOf(honest), []);
    const view = probeCliView(viewOf(honest));
    assert.equal(view.ok, true, view.lines.join('\n'));
    assert.equal(view.tally.outputs, 4);
    // the positive control, in the same run
    const deep = credentialExtra(65);
    assert.notDeepEqual(gateOf(deep), []);
    assert.equal(probeCliView(viewOf(deep)).ok, false);
});

// ---------------------------------------------------------------------------------------- every walk, thousands deep

const DEEP = 100_000;

test('the gate\'s walks read a schema 100,000 levels deep whole, on an explicit stack: no bound, no RangeError', BOUND, () => {
    const none = resolverOf({});
    // a secret marked at the bottom of a chain of properties
    const leaf: JsonObject = { type: 'string', 'x-gb-secret': true };
    let chain: JsonObject = leaf;
    for (let level = 0; level < DEEP; level++) chain = { type: 'object', properties: { inner: chain } };
    const [markers] = secretWalk(chain, none);
    assert.equal(markers.length, 1);
    assert.equal(markers[0][1], 'nested');
    assert.ok(markers[0][2] === leaf, 'the marked leaf itself');
    assert.equal(markers[0][0], Array.from({ length: DEEP }, () => 'inner').join('.'));
    // a property, a required name and an alternative at the bottom of a nest of compositions
    let anyOf: JsonObject = { type: 'object', properties: { deepest: { type: 'string' } } };
    let allOf: JsonObject = { type: 'object', properties: { deepest: { type: 'string' } }, required: ['deepest'] };
    const alternative: JsonObject = { const: 'deepest' };
    let oneOf: JsonObject = alternative;
    for (let level = 0; level < DEEP; level++) {
        anyOf = { anyOf: [anyOf] };
        allOf = { allOf: [allOf] };
        oneOf = { oneOf: [oneOf] };
    }
    assert.deepEqual(Object.keys(topProperties(anyOf, none)), ['deepest']);
    assert.deepEqual(topRequired(allOf, none), ['deepest']);
    const split = branches(oneOf, none);
    assert.equal(split.length, 1);
    // compared by identity: a failure's message would print the 100,000 levels and overflow the reporter's stack
    assert.ok(split[0] === alternative, 'the alternative at the bottom');
    // a chain of $ref, followed to its end; and a cycle, which names no schema
    const defs: JsonObject = { target: { type: 'string' } };
    for (let hop = 0; hop < DEEP; hop++) defs[`hop${hop}`] = { $ref: hop === DEEP - 1 ? '#/defs/target' : `#/defs/hop${hop + 1}` };
    const resolve = resolverOf({ defs });
    assert.ok(deref({ $ref: '#/defs/hop0' }, resolve) === defs.target, 'the chain followed to its end');
    assert.equal(refCycle({ $ref: '#/defs/hop0' }, resolve), false);
    const cyclic = resolverOf({ defs: { a: { $ref: '#/defs/b' }, b: { $ref: '#/defs/a' } } });
    assert.equal(deref({ $ref: '#/defs/a' }, cyclic), undefined);
    assert.equal(refCycle({ $ref: '#/defs/a' }, cyclic), true);
});

test('the probe reads a schema 100,000 levels deep whole: its site at the bottom found, the output red', BOUND, () => {
    let schema: JsonObject = { type: 'string', 'x-gb-secret': true };
    for (let level = 0; level < DEEP; level++) schema = { type: 'object', properties: { inner: schema }, required: ['inner'], additionalProperties: false };
    const view: ProbeDocuments = {
        'cli.json': { commands: [{ command: 'gb deep', operationId: 'deep', method: 'get', path: '/deep', outputs: [{ status: '200', kind: 'response', mediaType: 'application/json', schema: 'deep.json#/paths/~1deep/get/responses/200/content/application~1json/schema' }] }] },
        'deep.json': { paths: { '/deep': { get: { operationId: 'deep', responses: { '200': { description: 'deep', content: { 'application/json': { schema } } } } } } } },
    };
    const result = probeCliView(view);
    assert.equal(result.ok, false);
    assert.deepEqual(result.red, ['gb deep 200']);
    const [output] = result.outputs;
    assert.equal(output.sites.length, 1);
    assert.equal(output.sites[0].label, Array.from({ length: DEEP }, () => 'inner').join('.'));
    assert.equal(output.sites[0].admitted, false);
});

test('the validator refuses a schema deeper than its bound, as the gate\'s TooDeep, never as one error among the others', BOUND, () => {
    const none = resolverOf({});
    const wrapped = (levels: number): Json => {
        let schema: Json = { type: 'integer' };
        for (let level = 0; level < levels; level++) schema = { anyOf: [{ type: 'string' }, schema] };
        return schema;
    };
    assert.deepEqual(validate(1, wrapped(VALIDATE_DEPTH - 1), none), []);
    assert.deepEqual(validate('x', wrapped(VALIDATE_DEPTH - 1), none), []);
    assert.deepEqual(validate(true, wrapped(3), none), ['$: matches none of anyOf']);
    assert.throws(() => validate(1, wrapped(VALIDATE_DEPTH + 1), none), TooDeep);
});

// ---------------------------------------------------------------------------------------- each other bounded visit

const KEYS = 'POST /v1/projects/{projectId}/keys';

test('topProperties at every depth: a property 21 levels down a nest of unions changes the role\'s signature, as one 4 down does', BOUND, () => {
    // createKey's delivery with a property of its own in an alternative below 20 unions: the role's top-level properties
    // are not the delivery of a key's. A walk that stopped at 16 levels would hold the role.
    const note = (levels: number) => fromZod(responseSchema('createKey', '201',
        component('ApiKeyCreated').and(nestedUnion(levels, z.strictObject({ note: z.string() }), () => z.strictObject({}))) as unknown as z.ZodType));
    const role = `declaration: ${KEYS}: createKey 201 does not answer the delivery of a key (gbk_)`;
    for (const levels of [3, 20]) assert.ok(gateOf(note(levels)).some((l) => l.startsWith(role)), `${levels} levels: the role's line`);
});

test('topRequired at every depth: a name required 20 levels down a nest of allOf is required, as one 3 down is', BOUND, () => {
    // zod folds nested intersections of objects into one: the case is the JSON form's, as the variants are
    const requiresKind = (levels: number): DeclarationDocument => {
        const d = honestJson();
        let part: JsonObject = { properties: { kind: { type: 'string', const: 'ingest' } }, required: ['kind'] };
        for (let level = 1; level < levels; level++) part = { allOf: [part] };
        (schemasOf(d).Job as JsonObject).allOf = [part];
        return d as DeclarationDocument;
    };
    const line = "declaration: GET /v1/projects/{projectId}/jobs/{jobId}: Job required ['jobId', 'kind', 'state'] differs from x-gb-fields-always ['jobId', 'state']";
    for (const levels of [3, 20]) has(gateOf(requiresKind(levels)), line);
});

test('singleValue at every depth: an audience of one value 20 unions deep is an edge token in clear on the core, as one 3 deep is', BOUND, () => {
    const audience = (levels: number) => fromZod(shapeKey(component('ApiKeyCreated'), 'audience', nestedUnion(levels, z.literal('edge-rest'), () => z.literal('edge-rest'))));
    const clear = `declaration: ${KEYS}: createKey 201 answers an edge token in clear (a secret beside audience edge-rest)`;
    for (const levels of [3, 20]) assert.ok(gateOf(audience(levels)).some((l) => l.startsWith(clear)), `${levels} levels: the edge token in clear`);
});

test('reasonsOf at every depth: a refusal\'s reason 21 levels down is extra, as one 4 down is', BOUND, () => {
    const extraReason = (levels: number): DeclarationDocument => {
        const options = (component('RefusedOutcome') as unknown as { _zod: { def: { options: z.ZodType[] } } })._zod.def.options;
        return fromZod(() => {
            options.push(nestedUnion(levels, z.strictObject({ reason: z.literal('reason_not_written') }), () => z.strictObject({})));
            return () => {
                options.pop();
            };
        });
    };
    const line = "declaration: #/components/schemas/JobOutcome: refused reasons differ from the worker's: missing [], extra ['reason_not_written']";
    for (const levels of [3, 20]) has(gateOf(extraReason(levels)), line);
});

test('openObjects at every depth: an object left open 43 levels down an outcome is open, as one 6 down is', BOUND, () => {
    // the outcome's names are the worker's: the chain is made of redactedLarge alone, a name a success holds
    const open = (levels: number): DeclarationDocument => {
        let chain: z.ZodType = z.looseObject({});
        for (let level = 0; level < levels; level++) chain = z.strictObject({ redactedLarge: chain.optional() });
        return fromZod(shapeKey(component('SucceededOutcome'), 'redactedLarge', z.union([z.number().int().min(1), chain]).optional()));
    };
    const at = (levels: number): string => `#/components/schemas/SucceededOutcome/properties/redactedLarge/anyOf/1${'/properties/redactedLarge'.repeat(levels)}`;
    for (const levels of [3, 40]) has(gateOf(open(levels)), `declaration: #/components/schemas/JobOutcome: the succeeded outcome is open at ${at(levels)}: an outcome is a closed object, its members the worker's`);
});

test('branches at every depth: an encrypted reply 12 unions down a response is one, without x-gb-reply, as one 3 down is', BOUND, () => {
    const encrypted = (levels: number) => fromZod(responseSchema('getKey', '200', z.union([SCHEMAS.ApiKey, nestedUnion(levels, SCHEMAS.EncryptedReply, () => z.strictObject({}))])));
    const line = 'declaration: GET /v1/projects/{projectId}/keys/{keyId}: response 200 answers an encrypted reply without x-gb-reply: its plaintext and the origin of its reply key are undeclared';
    for (const levels of [3, 12]) has(gateOf(encrypted(levels)), line);
});

test('deref follows every hop: a dryRun 33 $ref away on a sealed operation is seen, as one 3 away is', BOUND, () => {
    // deref and the emitter's resolve (packages/surface/src/emission.ts) follow every hop: a chain cut at a bound would
    // leave the gate a parameter without a name, and the sealed ingest's dryRun unseen.
    const dryRun = (hops: number): DeclarationDocument => {
        const d = honestJson();
        const parameters = parametersOf(d);
        for (let hop = 0; hop < hops - 1; hop++) parameters[`Hop${hop}`] = { $ref: hop === hops - 2 ? '#/components/parameters/DryRun' : `#/components/parameters/Hop${hop + 1}` };
        (operationOf(d, 'ingestMemory').parameters as Json[]).push({ $ref: '#/components/parameters/Hop0' });
        return d as DeclarationDocument;
    };
    const route = 'POST /v1/projects/{projectId}/spaces/{spaceId}/memories';
    for (const hops of [3, 33]) {
        const lines = gateOf(dryRun(hops));
        has(lines, `declaration: ${route}: dryRun on a sealed operation`);
        has(lines, `declaration: ${route}: dryRun without a 200 response of DryRunResult: the dry run's result, { wouldAccept: true }, by its structure`);
    }
});

test('a cycle of $ref names no schema: the gate says so where each of its pointers is, and of a chain that ends says nothing', BOUND, () => {
    const pointing = (target: string): DeclarationDocument => {
        const d = honestJson();
        const parameters = parametersOf(d);
        parameters.CycleA = { $ref: '#/components/parameters/CycleB' };
        parameters.CycleB = { $ref: target };
        (operationOf(d, 'listProjects').parameters as Json[]).push({ $ref: '#/components/parameters/CycleA' });
        return d as DeclarationDocument;
    };
    const honest = describe(SURFACE).operations as JsonObject[];
    const index = honest.findIndex((o) => o.operationId === 'listProjects');
    const pushed = (honest[index].parameters as Json[]).length;
    const lines = gateOf(pointing('#/components/parameters/CycleA'));
    has(lines, 'declaration: #/components/parameters/CycleA: $ref #/components/parameters/CycleB is a cycle of references: it names no schema');
    has(lines, 'declaration: #/components/parameters/CycleB: $ref #/components/parameters/CycleA is a cycle of references: it names no schema');
    has(lines, `declaration: #/operations/${index}/parameters/${pushed}: $ref #/components/parameters/CycleA is a cycle of references: it names no schema`);
    // the control: the same chain ending at a parameter, in the same run
    lacks(gateOf(pointing('#/components/parameters/Limit')), 'is a cycle of references');
});

test('the gate\'s validator refuses an outcome deeper than its bound: a problem of its own, where the negative control was held', BOUND, () => {
    // A success's count, written as a union whose other branch admits a negative one 70 unions down: the worker's
    // successes match the first branch, and the negative control matches only the deep one. `too deep` read as one
    // error among the others is a mismatch of anyOf: the control would not validate, and nothing would be red.
    const written = (levels: number) => fromZod(shapeKey(component('SucceededOutcome'), 'written',
        z.union([z.number().int().min(0), nestedUnion(levels, z.number().int(), () => z.literal('x'))])));
    has(gateOf(written(3)), 'declaration: #/components/schemas/JobOutcome: negative control written-negative validates against the succeeded outcome (a negative count)');
    const deep = gateOf(written(70));
    has(deep, 'declaration: #/components/schemas/JobOutcome: negative control written-negative against the succeeded outcome cannot be validated: '
        + '$.written: the schema is deeper than 64 levels: the gate does not judge an outcome on a schema it cannot read whole');
    lacks(deep, 'negative control written-negative validates');
});

// ---------------------------------------------------------------------------------------- the probe's other walks

/** The honest view with the stdout schema of gb auth login's 201 changed by `edit`. */
function loginStdout(edit: (stdout: JsonObject) => void): Record<string, JsonObject> {
    const view = viewOf(describe(SURFACE));
    const login = ((view['cli.json'].commands as JsonObject[]).find((c) => c.command === 'gb auth login') as JsonObject);
    edit(((login.outputs as JsonObject[]).find((o) => o.status === '201') as JsonObject).stdout as JsonObject);
    return view;
}

test('the probe\'s topNames at every depth: a stdout naming the bearer 20 levels down a nest of anyOf prints it, as one 3 down does', BOUND, () => {
    const naming = (levels: number) => loginStdout((stdout) => {
        let part: JsonObject = { properties: { bearer: { type: 'string' } } };
        for (let level = 1; level < levels; level++) part = { anyOf: [part] };
        stdout.anyOf = [part];
    });
    for (const levels of [3, 20]) {
        const result = probeCliView(naming(levels));
        assert.equal(result.ok, false, `${levels} levels`);
        const login = result.outputs.find((o) => o.command === 'gb auth login');
        assert.deepEqual(login?.leaked, ['bearer'], `${levels} levels: the bearer's canary on the declared stdout`);
    }
});

test('the probe\'s validator refuses a stdout deeper than its bound: red with the reason, where a oneOf matched once', BOUND, () => {
    // The projection matches {} and a branch wrapped 70 levels deep: two branches of a oneOf, so outside its schema. A
    // validator that said `too deep` of the deep one would read a mismatch, the oneOf matched once: green.
    const twice = (levels: number) => loginStdout((stdout) => {
        let wrapped: JsonObject = {};
        for (let level = 0; level < levels; level++) wrapped = { allOf: [wrapped] };
        stdout.oneOf = [{}, wrapped];
    });
    const shallow = probeCliView(twice(3));
    assert.equal(shallow.ok, false);
    assert.ok(shallow.outputs.find((o) => o.command === 'gb auth login')?.problems.includes('the stdout falls outside its declared projection ($: 2 branches of oneOf)'));
    const deep = probeCliView(twice(70));
    assert.equal(deep.ok, false);
    assert.deepEqual(deep.red, ['gb auth login 201']);
    assert.ok(deep.outputs.find((o) => o.command === 'gb auth login')?.problems.includes("a schema the probe cannot read whole: ['$: the schema is deeper than 64 levels']"), deep.lines.join('\n'));
});

test('the probe\'s validator refuses a payload deeper than its bound: red with the reason, where the payload\'s check said nothing', BOUND, () => {
    // gb auth login's delivery with a member of its own, required, wrapped 70 levels deep: the payload's check is the
    // probe's own control on its synthetic value, which no verdict read. The refusal is the output's red; within the
    // bound the same member is read, the payload valid, and the output green, the zero beside it in the same run.
    const wrappedMember = (levels: number): Record<string, JsonObject> => {
        const view = viewOf(describe(SURFACE));
        let member: JsonObject = { type: 'string' };
        for (let level = 0; level < levels; level++) member = { allOf: [member] };
        const created = (((view['openapi-core.json'].components as JsonObject).schemas as JsonObject).SessionCreated as JsonObject);
        (created.properties as JsonObject).wrapped = member;
        created.required = [...(created.required as string[]), 'wrapped'];
        return view;
    };
    const login = (result: ReturnType<typeof probeCliView>) => result.outputs.find((o) => o.command === 'gb auth login');
    const shallow = probeCliView(wrappedMember(3));
    assert.equal(shallow.ok, true, shallow.lines.join('\n'));
    assert.deepEqual(login(shallow)?.problems, []);
    const deep = probeCliView(wrappedMember(70));
    assert.equal(deep.ok, false);
    assert.deepEqual(deep.red, ['gb auth login 201']);
    assert.deepEqual(login(deep)?.problems, ["a schema the probe cannot read whole: ['$.wrapped: the schema is deeper than 64 levels']"]);
});

// ------------------------------------------------------------- the emitter's chains, whole; the bounds kept, each loud

test('the emitter follows a chain of $ref whole and refuses a cycle of them, which the gate reports as G0\'s', BOUND, () => {
    // packages/surface/src/emission.ts, resolve: every hop of a chain, and a chain that comes back to a $ref it has
    // followed refused, naming it; the gate makes each emission on its own and reports the refusal (tools/surface/gate.ts,
    // checkEquality). A chain past 33 hops is no "$ref cycle", which a bound on its hops would call it.
    const answering = (d: JsonObject, schema: Json): void => {
        ((((operationOf(d, 'createKey').responses as JsonObject)['201'] as JsonObject).content as JsonObject)['application/json'] as JsonObject).schema = schema;
    };
    const chained = (hops: number): DeclarationDocument => {
        const d = honestJson();
        const schemas = schemasOf(d);
        for (let hop = 0; hop < hops - 1; hop++) schemas[`Hop${hop}`] = { $ref: hop === hops - 2 ? '#/components/schemas/ApiKeyCreated' : `#/components/schemas/Hop${hop + 1}` };
        answering(d, { $ref: '#/components/schemas/Hop0' });
        return d as DeclarationDocument;
    };
    for (const hops of [33, 40, 200]) assert.deepEqual(gateOf(chained(hops)), [], `${hops} hops: the chain followed whole, the gate green`);
    const cycle = honestJson();
    Object.assign(schemasOf(cycle), { Hop0: { $ref: '#/components/schemas/Hop1' }, Hop1: { $ref: '#/components/schemas/Hop0' } });
    answering(cycle, { $ref: '#/components/schemas/Hop0' });
    has(gateOf(cycle as DeclarationDocument), 'G0: the emitter fails on cli.json: Error: a $ref cycle, back at #/components/schemas/Hop0');
});

test('a bound kept, loud: a name of a secret whose string hides below 16 compositions has no canary, and its output is red all the same', BOUND, () => {
    // cliProbe.ts, takesAString: an admitted site's node is a string, read at once; a site the walk reaches past the
    // bound is never admitted, and an output with a site it does not admit is red whatever its canary.
    const view = viewOf(describe(SURFACE));
    let token: JsonObject = { type: 'string' };
    for (let level = 0; level < 20; level++) token = { allOf: [token] };
    const credential = (((view['openapi-core.json'].components as JsonObject).schemas as JsonObject).Credential as JsonObject);
    (credential.properties as JsonObject).token = token;
    const result = probeCliView(view);
    assert.equal(result.ok, false);
    const status = result.outputs.find((o) => o.command === 'gb auth status');
    assert.deepEqual(status?.sites, [{ label: 'token', kind: 'name', admitted: false }]);
    assert.deepEqual(status?.canaries, []);
    assert.ok(status?.problems.includes("secret(s) the projection cannot represent: ['token']"));
});

// ------------------------------------------------------------------- what a walk must not miss: whole canaries, alternatives, a member named __proto__

/** Several changes of the zod source made in order, and undone in the reverse order. */
const together = (...changes: Array<() => () => void>) => (): (() => void) => {
    const undo = changes.map((change) => change());
    return () => {
        for (const each of undo.reverse()) each();
    };
};

/** A string marked x-gb-secret: true, made anew, since a zod schema takes one note. */
const markedSecret = (): z.ZodType => annotate(z.string(), { 'x-gb-secret': true });

const edgeToken = (result: ReturnType<typeof probeCliView>) => result.outputs.find((o) => o.command === 'gb auth edge-token');

// @lesson -- red with the probe telling an encrypted reply by the HTTP schema or a member of its oneOf one level down,
// never an anyOf: a union of the encrypted reply alone, which zod writes as an anyOf, is read as the HTTP schema, which
// holds no site, and the output is skipped -- green, where the gate is red: a bound read as an answer, in the probe.
test('the probe finds an encrypted reply among a response\'s alternatives at every depth, and walks its plaintext: a leak there red in the probe alone, from the zod source and in the JSON form', BOUND, () => {
    const wrapped = responseSchema('createEdgeToken', '201', z.union([SCHEMAS.EncryptedReply]));
    const tokenCreated = component('EdgeTokenCreated');
    // honest, wrapped: its plaintext walked, its token's canary on no stdout, green
    const honest = probeCliView(viewOf(fromZod(wrapped)));
    assert.equal(honest.ok, true, honest.lines.join('\n'));
    assert.deepEqual(edgeToken(honest)?.sites, [{ label: 'token', kind: 'marker', admitted: true }]);
    // a top-level secret its projection does not omit: its canary reaches the stdout
    const top = probeCliView(viewOf(fromZod(together(wrapped, shapeKey(tokenCreated, 'refresh', markedSecret())))));
    assert.equal(top.ok, false);
    assert.deepEqual(edgeToken(top)?.leaked, ['refresh']);
    // a secret below a property, which a projection cannot represent
    const nested = probeCliView(viewOf(fromZod(together(wrapped, shapeKey(tokenCreated, 'extra', z.strictObject({ secret: markedSecret() }).optional())))));
    assert.equal(nested.ok, false);
    assert.ok(edgeToken(nested)?.problems.includes("secret(s) the projection cannot represent: ['extra.secret']"), JSON.stringify(edgeToken(nested)?.problems));
    // deeper, in the JSON form: an allOf of a oneOf of the encrypted reply, three levels, the leak at the top of the plaintext
    const d = honestJson();
    ((((operationOf(d, 'createEdgeToken').responses as JsonObject)['201'] as JsonObject).content as JsonObject)['application/json'] as JsonObject).schema = {
        allOf: [{ oneOf: [{ anyOf: [{ $ref: '#/components/schemas/EncryptedReply' }] }] }],
    };
    ((schemasOf(d).EdgeTokenCreated as JsonObject).properties as JsonObject).refresh = { type: 'string', 'x-gb-secret': true };
    const deep = probeCliView(viewOf(d as DeclarationDocument));
    assert.equal(deep.ok, false);
    assert.deepEqual(edgeToken(deep)?.leaked, ['refresh']);
    // the control, in the same run: the leak on the HTTP schema as declared, no union around it, red
    const plain = probeCliView(viewOf(fromZod(shapeKey(tokenCreated, 'refresh', markedSecret()))));
    assert.deepEqual(edgeToken(plain)?.leaked, ['refresh']);
});

// @lesson -- red with the probe's control looking for a canary's text alone: site 1's is a part of site 10's, so that
// with eleven sites a canary the generator leaves out past its 32 levels passes the control, its leak not looked for.
test('the probe\'s control finds each canary whole: with eleven sites, the one its generator leaves out below 32 levels fails the control, as with ten', BOUND, () => {
    const marked = () => ({ type: 'string', 'x-gb-secret': true });
    const view = (levels: number, last: number): ProbeDocuments => {
        let chain: JsonObject = { type: 'object', properties: { tDeep: marked() } };
        for (let level = 0; level < levels; level++) chain = { allOf: [chain] };
        const rest: JsonObject = { type: 'object', properties: {} };
        for (let i = 2; i <= last; i++) (rest.properties as JsonObject)[`t${i}`] = marked();
        const response = { type: 'object', allOf: [{ type: 'object', properties: { t0: marked() } }, chain, rest] };
        const omit = ['t0', ...Array.from({ length: last - 1 }, (_, k) => `t${k + 2}`)];
        const stored = { type: ['object', 'null'], additionalProperties: false, required: ['kind', 'location'], properties: { kind: { type: 'string', enum: ['keychain'] }, location: { type: 'string' } } };
        const stdout = { type: 'object', additionalProperties: false, required: ['stored'], properties: { tDeep: { type: 'string' }, stored } };
        return {
            'cli.json': {
                commands: [{
                    command: 'gb x', operationId: 'x', method: 'post', path: '/x',
                    outputs: [{ status: '201', kind: 'projection', mediaType: 'application/json', from: 'doc.json#/paths/~1x/post/responses/201/content/application~1json/schema', omit, store: { kinds: ['keychain'], default: 'keychain' }, stdout }],
                }],
            },
            'doc.json': { paths: { '/x': { post: { operationId: 'x', responses: { '201': { description: 'x', content: { 'application/json': { schema: response } } } } } } } },
        };
    };
    const missing = 'a canary is not in the serialization of the plaintext: the probe cannot see that leak';
    for (const last of [10, 11, 12]) {
        const deep = probeCliView(view(40, last));
        assert.equal(deep.ok, false, `${last + 1} sites`);
        assert.ok(deep.outputs[0].problems.includes(missing), `${last + 1} sites: ${JSON.stringify(deep.outputs[0].problems)}`);
    }
    // the control: site 1 within the generator's bound, its canary placed, and seen on the stdout the projection declares
    const shallow = probeCliView(view(3, 11));
    assert.deepEqual(shallow.outputs[0].leaked, ['tDeep']);
    assert.ok(!shallow.outputs[0].problems.includes(missing));
});

/**
 * A secret component, an audience's, and a union of the encrypted reply alone: registered once for this process, listed in
 * the declaration only while a case runs.
 */
const SecretKey = registered('SecretKey', annotate(z.string().nullable(), { description: 'gbk_...', 'x-gb-secret': true }));
const EdgeAudience = registered('EdgeAudience', z.literal('edge-rest'));
const WrappedReply = registered('WrappedReply', z.union([SCHEMAS.EncryptedReply]));

/** A change that lists a registered component in the declaration while it runs. */
const listed = (name: string, schema: z.ZodType) => (): (() => void) => {
    SCHEMAS[name] = schema;
    return () => {
        delete SCHEMAS[name];
    };
};

/** KeyAdopted's apiKey the component SecretKey, and SecretKey again as replaced.copy: one component on two ways. */
const secretKeyTwice = (copy: z.ZodType) => (): (() => void) => {
    const shape = component('KeyAdopted').shape as Record<string, z.ZodType>;
    const before = { apiKey: shape.apiKey, replaced: shape.replaced };
    const replaced = before.replaced as unknown as ZodObject;
    shape.apiKey = SecretKey;
    shape.replaced = z.strictObject({ keyId: replaced.shape.keyId, revokedAt: replaced.shape.revokedAt, copy: copy.optional() });
    return () => {
        shape.apiKey = before.apiKey;
        shape.replaced = before.replaced;
    };
};

// @lesson -- red with a walk whose answer depends on the way -- a secret's, a single value's, an alternative's -- ending
// at a $ref followed anywhere rather than on its way: a component reached on two ways is read on each.
test('a component reached on two ways is read on each, as the walks whose answer depends on the way read it: a secret, an alternative, a single value', BOUND, () => {
    const ADOPT = 'POST /v1/projects/{projectId}/keys/{keyId}/adoptions';
    const nestedAt = (source: string) => `${source}: ${ADOPT}: a secret nested at ['replaced.copy']: ${NESTED}`;
    // a secret: the gate's walk and the probe's find the component at replaced.copy as well as at apiKey
    const twice = fromZod(together(listed('SecretKey', SecretKey), secretKeyTwice(SecretKey)));
    const lines = gateOf(twice);
    for (const source of ['declaration', 'openapi-core.json']) has(lines, nestedAt(source));
    const adopt = probeCliView(viewOf(twice)).outputs.find((o) => o.command === 'gb keys adopt <keyId>');
    assert.ok(adopt?.sites.some((site) => site.label === 'replaced.copy' && !site.admitted), JSON.stringify(adopt?.sites));
    // the control: the copy an inline marked string, which no walk can pass over
    const inline = fromZod(together(listed('SecretKey', SecretKey), secretKeyTwice(markedSecret())));
    for (const source of ['declaration', 'openapi-core.json']) has(gateOf(inline), nestedAt(source));
    // a single value: an audience that is a union of one component twice is that value, beside a secret on the core
    const audience = gateOf(fromZod(together(listed('EdgeAudience', EdgeAudience), shapeKey(component('ApiKeyCreated'), 'audience', z.union([EdgeAudience, EdgeAudience])))));
    assert.ok(audience.some((line) => line.startsWith('declaration: POST /v1/projects/{projectId}/keys: createKey 201 answers an edge token in clear')), audience.join('\n'));
    // an alternative: a union of one component twice is two alternatives, and the delivery of a key is one answer alone
    const alternatives = gateOf(fromZod(responseSchema('createKey', '201', z.union([SCHEMAS.ApiKeyCreated, SCHEMAS.ApiKeyCreated]))));
    assert.ok(alternatives.some((line) => line.startsWith('declaration: POST /v1/projects/{projectId}/keys: createKey 201 does not answer the delivery of a key')), alternatives.join('\n'));
});

// @lesson -- red with the probe's alternatives leaving a response's $ref unfollowed: a union behind a component of its
// own, as zod writes a registered union, is read as no encrypted reply, its output skipped, and its leak green. The case
// above writes each union inline, or names the encrypted reply in it: only this one reaches the union by a $ref.
test('the probe follows a response\'s $ref to a component that is a union of the encrypted reply, and walks its plaintext: a leak there red', BOUND, () => {
    const named = together(listed('WrappedReply', WrappedReply), responseSchema('createEdgeToken', '201', WrappedReply));
    // the shape this case is about, as zod writes it: the response a $ref, the component a union of the encrypted reply
    const d = fromZod(named) as unknown as JsonObject;
    const media = (((operationOf(d, 'createEdgeToken').responses as JsonObject)['201'] as JsonObject).content as JsonObject)['application/json'] as JsonObject;
    assert.deepEqual(media.schema, { $ref: '#/components/schemas/WrappedReply' });
    assert.deepEqual(schemasOf(d).WrappedReply, { anyOf: [{ $ref: '#/components/schemas/EncryptedReply' }] });
    // honest: its plaintext walked, its token's canary on no stdout, green
    const honest = probeCliView(viewOf(fromZod(named)));
    assert.equal(honest.ok, true, honest.lines.join('\n'));
    assert.deepEqual(edgeToken(honest)?.sites, [{ label: 'token', kind: 'marker', admitted: true }]);
    // a top-level secret its projection does not omit: its canary reaches the stdout, red
    const leak = probeCliView(viewOf(fromZod(together(named, shapeKey(component('EdgeTokenCreated'), 'refresh', markedSecret())))));
    assert.equal(leak.ok, false);
    assert.deepEqual(edgeToken(leak)?.leaked, ['refresh']);
});

// @lesson -- red with the gate's top properties putting a member by assignment, which takes a name `__proto__` for the
// prototype and drops it: a composition's member of that name is one of the top properties' own, as the root's is.
test('the top properties of a composition hold a member named __proto__ as their own, as the root\'s', () => {
    const member = JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string"},"plain":{"type":"string"}}}') as JsonObject;
    const props = topProperties({ allOf: [member] }, resolverOf({}));
    assert.ok(Object.prototype.hasOwnProperty.call(props, '__proto__'), 'the member named __proto__ is the object\'s own');
    assert.ok(Object.prototype.hasOwnProperty.call(props, 'plain'), 'the control');
});
