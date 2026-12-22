// What a later 1.x release adds to an answer stops no client of this one: the opened schemas (packages/surface/src/opened.ts) the SDKs
// read an answer and a refusal by, and the ones the MCP's tools publish of theirs, on every place of every answer of the core and of the
// edge where a release may write more (testing/growths.ts) -- each growth refused by the declared schema where it is closed, and taken by
// the opened one --; and what no release may answer refused by both, but within a union, whose opened form asks what every form of it does.
// The Python SDK reads by the same table (packages/anchor/python/genesysbrain/generated.py, READ_SCHEMAS), its validator held to this one's
// by the common vectors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MCP_TOOLS } from '../../packages/sdk/src/index.ts';
import { READ_SCHEMAS } from '../../packages/sdk/src/generated.ts';
import { isObject, resolverOf, validate, type Json, type JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { opened } from '../../packages/surface/src/opened.ts';
import { WIDER_FORMS } from '../../packages/surface/src/widerForms.ts';
import { forTheSdks } from './generate.ts';
import { growthsOf, type Growth } from './testing/growths.ts';

const REPO = join(import.meta.dirname, '..', '..');
const emitted = (name: string) => JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', name), 'utf8')) as JsonObject;
const SERVED = emitted('openapi-served.json');
const EDGE = emitted('openapi-edge-served.json');
const resolveRead = resolverOf({ components: { schemas: READ_SCHEMAS } } as unknown as Json);
const taken = (value: Json, schema: Json, resolve: ReturnType<typeof resolverOf>) => validate(value, schema, resolve).length === 0;
const said = (g: Growth) => `${g.kind}: ${g.operationId} ${g.status}, ${g.place}`;

/** The kinds a later release may write, and those no release may. */
const GROWS: ReadonlySet<Growth['kind']> = new Set(['member', 'value', 'bound', 'form']);

const CORE = growthsOf(SERVED, forTheSdks);

// @lesson -- red with an answer read against its declared schema (packages/sdk/src/client.ts), or with a word a release may write past left in the
// opened one (packages/surface/src/opened.ts, PASSED), a closed object's among them: what a later server adds there refused the whole answer,
// its write done.
test('@lesson each answer of the core grown at each place it may grow -- a member, a value, a bound, a form of a union -- is taken by the schemas the SDKs read by; what no release may answer -- a required member gone, another type, a text of another form -- is refused, but within a union, which asks what every form of it does', () => {
    const resolve = resolverOf(SERVED);
    assert.deepEqual(CORE.filter((g) => !taken(g.known, g.schema, resolve) || !taken(g.known, g.schema, resolveRead)).map(said), [], 'the control: each answer of today holds both');
    const grown = CORE.filter((g) => GROWS.has(g.kind));
    assert.deepEqual(grown.filter((g) => !taken(g.changed, g.schema, resolveRead)).map(said), []);
    const refusedToday = grown.filter((g) => !taken(g.changed, g.schema, resolve));
    assert.ok(refusedToday.length > 200, `the control: the declared schemas refuse ${refusedToday.length} of the ${grown.length}`);
    for (const kind of GROWS) assert.ok(refusedToday.some((g) => g.kind === kind), `the control: a ${kind} the declared schemas refuse`);
    const never = CORE.filter((g) => !GROWS.has(g.kind) && !g.inUnion);
    assert.ok(never.length > 300, `${never.length} answers of no release`);
    assert.deepEqual(never.filter((g) => taken(g.changed, g.schema, resolveRead)).map(said), []);
});

test('the opened table holds the components an answer or the problem reaches, each asking no list, no constant, no bound, no closed object and no union', () => {
    const words = (schema: Json): string[] => (Array.isArray(schema) ? schema.flatMap(words) : !isObject(schema) ? [] : Object.entries(schema).flatMap(([word, value]) => (
        word === 'properties' ? Object.values(value as JsonObject).flatMap(words) : [word, ...words(value)])));
    assert.deepEqual([...new Set(Object.values(READ_SCHEMAS).flatMap((schema) => words(schema as Json)))].sort(), ['$ref', 'items', 'pattern', 'required', 'type']);
    assert.ok(['Problem', 'Job', 'SearchResult', 'ListedIdentity'].every((name) => name in READ_SCHEMAS) && !('ApiKeyCreate' in READ_SCHEMAS), 'a request\'s body in none of it');
});

// @lesson -- red with the MCP's output schemas the operations' as declared (packages/surface/src/emission.ts, buildMcp): a host that holds a
// tool's answer to its schema, as the protocol asks one to, refused the answer of a server a release later; and with what the schema lists left
// out of the opened one: a model read no value of a job's state.
test('@lesson the answer of each MCP tool, the local server\'s and the hosted one\'s, grown at each place it may grow, holds the output schema its server lists; which still writes each value and each form a release knows', () => {
    type Tool = { readonly name: string; readonly server: 'local' | 'hosted'; readonly operations: ReadonlyArray<{ readonly operationId: string }>; readonly outputSchema: Json };
    const view = emitted('mcp.json').tools as unknown as readonly Tool[];
    assert.deepEqual(MCP_TOOLS.map((tool) => tool.outputSchema), [...view].filter((tool) => tool.server === 'local').sort((a, b) => (a.name < b.name ? -1 : 1)).map((tool) => tool.outputSchema), 'the local server\'s table');
    let held = 0;
    for (const tool of view) {
        const [document, operationId] = [tool.server === 'local' ? SERVED : EDGE, tool.operations[0]!.operationId];
        const growths = growthsOf(document, (operation) => operation.operationId === operationId);
        const resolve = resolverOf(tool.outputSchema);
        const grown = growths.filter((g) => GROWS.has(g.kind));
        assert.ok(grown.length > 0, tool.name);
        assert.deepEqual(grown.filter((g) => !taken(g.changed, tool.outputSchema, resolve)).map(said), [], `${tool.server} ${tool.name}`);
        assert.deepEqual(growths.filter((g) => !GROWS.has(g.kind) && !g.inUnion && taken(g.changed, tool.outputSchema, resolve)).map(said), [], `${tool.server} ${tool.name}: what no release answers`);
        held += grown.length;
        // What its operation's answer lists, a value or a constant, stays written for a model that reads the schema.
        const written = JSON.stringify(tool.outputSchema);
        const lists = new Set<string>();
        for (const g of growths) if (g.kind === 'value') lists.add(g.place);
        assert.ok(lists.size === 0 || written.includes('"anyOf":[{"enum":['), tool.name);
    }
    assert.ok(held > 300, `${held} growths held`);
    const job = view.find((tool) => tool.name === 'genesysbrain_get_job')!.outputSchema as { readonly $defs: { readonly Job: { readonly properties: { readonly state: Json } }; readonly JobOutcome: { readonly anyOf: Json } } };
    assert.deepEqual(job.$defs.Job.properties.state, { type: 'string', anyOf: [{ enum: ['queued', 'running', 'succeeded', 'refused', 'failed', 'abandoned'] }, {}] });
    assert.deepEqual(job.$defs.JobOutcome.anyOf, [...['Succeeded', 'Refused', 'Failed', 'Abandoned'].map((state) => ({ $ref: `#/$defs/${state}Outcome` })), {}]);
});

/** What a schema asks once opened, by an instance it takes and one it refuses. */
const OPENED: ReadonlyArray<readonly [what: string, schema: Json, takes: readonly Json[], refuses: readonly Json[]]> = [
    ['a closed list of texts', { type: 'string', enum: ['a', 'b'] }, ['a', 'c'], [1, null]],
    ['a list that names no type: its values\'', { enum: ['a', null] }, ['c', null], [1]],
    ['a constant', { type: 'integer', const: 1 }, [2], ['1']],
    ['a closed object', { type: 'object', additionalProperties: false, properties: { a: { type: 'string', maxLength: 1 } }, required: ['a'] }, [{ a: 'xx', b: 1 }], [{ b: 1 }, { a: 1 }]],
    ['a map of a closed list of names', { type: 'object', propertyNames: { type: 'string', enum: ['a'] }, additionalProperties: { type: 'integer', maximum: 3 } }, [{ a: 1, b: 9 }], [{ b: 'x' }]],
    ['a list and its bounds', { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 1, uniqueItems: true }, [[1, 1], []], [['x']]],
    ['a tuple: its places each required, one more taken', { type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }], items: false, minItems: 2, maxItems: 2 }, [['x', 1], ['x', 1, 'later']], [['x'], [1, 1]]],
    ['a member no value may hold', { type: 'object', properties: { a: false } }, [{ a: 1 }], []],
    ['a union: what every form asks, one of their types', { oneOf: [{ type: 'object', properties: { k: { const: 'a', type: 'string' }, n: { type: 'integer' } }, required: ['k', 'n'] },
        { type: 'object', properties: { k: { const: 'b', type: 'string' }, t: { type: 'string' } }, required: ['k', 't'] }] }, [{ k: 'c' }, { k: 'a', n: 1 }, { k: 'a', n: 'later' }], [{}, { k: 1 }, 'a']],
    ['a union with null: the object it is', { anyOf: [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'integer' } }, required: ['a'] }, { type: 'null' }] }, [null, { a: 'x' }], [{}, { a: 'x', b: 'x' }, 1]],
    ['a union of texts of two forms', { anyOf: [{ type: 'string', pattern: '^a$' }, { type: 'string', pattern: '^b$' }] }, ['c'], [1]],
    ['a union of texts of one form', { anyOf: [{ type: 'string', pattern: '^a$', maxLength: 1 }, { type: ['string', 'null'], pattern: '^a$' }] }, ['a', null], ['c']],
    ['a union of lists: what their items are alike', { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'array', items: { type: 'integer' } }] }, [['x', 1]], [[true]]],
    ['a union beside words of its own', { type: 'object', required: ['z'], properties: { z: { type: 'string' } }, oneOf: [{ type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
        { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['a', 'b'] }] }, [{ z: 'x', a: 'x' }], [{ a: 'x' }, { z: 'x' }]],
    ['a member one form of a union never holds: another\'s, held to it', { oneOf: [{ type: 'object', properties: { id: { type: 'string', pattern: '^x$' } }, required: ['id'] }, { type: 'object', properties: { id: false } }] },
        [{}, { id: 'x' }], [{ id: 'y' }, { id: 1 }]],
    ['a union one form of which asks nothing', { anyOf: [{ type: 'string' }, {}] }, ['x', 1], []],
    ['a text whose form is a list of types', { type: 'string', pattern: [...WIDER_FORMS.keys()][0]! }, ['[PERSON_0123456789abcdef]', '[VEHICLE_0123456789abcdef]', '[LICENCE_PLATE_0123456789abcdef]'], ['[person_0123456789abcdef]', 'PERSON_0123456789abcdef', '[PERSON_01]', 'TEST Ada']],
    ['a text whose form is a list of classes', { type: 'string', pattern: [...WIDER_FORMS.keys()][1]! }, ['person', 'person_agent', 'host_0a1b2c', `app_${'0'.repeat(24)}`, 'service', 'service_account', 'service_0a1b2c'],
        ['Person', 'TEST Ada', 'ada@test.example', '', 'app_', 'app_1', 'host_0a1b', 'app_0a1b2z', `key_${'0'.repeat(24)}_1`]],
];

test('a schema opened asks each value\'s type, each member required, each text\'s form, and of a union what every form of it does; opened again it is the same; written with what is known, it asks no more and no less', () => {
    for (const [what, schema, takes, refuses] of OPENED) {
        const resolve = resolverOf(schema);
        const how = { resolve, wider: WIDER_FORMS };
        for (const read of [opened(schema, how), opened(opened(schema, how), how), opened(schema, { ...how, known: true })]) {
            for (const value of takes) assert.deepEqual(validate(value, read, resolve), [], `${what}: ${JSON.stringify(value)} by ${JSON.stringify(read)}`);
            for (const value of refuses) assert.ok(!taken(value, read, resolve), `${what}: ${JSON.stringify(value)} by ${JSON.stringify(read)}`);
        }
    }
});

test('a text of an answer whose form lists alternatives is one of those the clients read by a wider form, or an id or a day of forms no release may add to', () => {
    const patterns = new Set<string>();
    const collect = (schema: Json): void => {
        if (Array.isArray(schema)) schema.forEach(collect);
        else if (isObject(schema)) for (const [word, value] of Object.entries(schema)) if (word === 'pattern' && typeof value === 'string') patterns.add(value); else collect(value);
    };
    collect(Object.fromEntries(Object.keys(READ_SCHEMAS).map((name) => [name, ((SERVED.components as JsonObject).schemas as JsonObject)[name]!])));
    const lists = [...patterns].filter((pattern) => /\|/u.test(pattern));
    const forms = lists.filter((pattern) => !WIDER_FORMS.has(pattern));
    assert.deepEqual([...WIDER_FORMS.keys()].filter((pattern) => !patterns.has(pattern)), [], 'each wider form is of a text an answer holds');
    assert.ok(forms.every((pattern) => new RegExp(pattern, 'u').test('2028-02-29') || new RegExp(pattern, 'u').test(`doc_${'0'.repeat(32)}`)), forms.join('\n'));
});
